import { randomBytes } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization } from "better-auth/plugins";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { accountHash, AUTH_RATE_LIMIT, authRateLimitKey, checkDistributedRateLimit } from "@/lib/rate-limit";
import {
  isInstanceOwner,
  onUserCreated,
  resolveActiveOrganizationId,
} from "@/server/auth/on-signup";
import { revokeExternalAccess } from "@/server/auth/revoke-access";
import { isPublicSignupAllowed } from "@/server/auth/registration";
import { requestClientKeyFromHeaders } from "@/lib/http/body";
import { recordSignIn } from "@/server/audit/record";

/**
 * Contexto interno del proceso: permite que el alta de cuentas hechas por el
 * servidor —cuentas de equipo y altas de cliente (Ajustes → Equipo)— atraviese
 * el gate de registro cerrado. No es alcanzable desde fuera: solo envuelve
 * llamadas server-side.
 */
const globalForSignup = globalThis as unknown as {
  __zorroInternalSignup?: AsyncLocalStorage<boolean>;
};

// En globalThis: los módulos pueden evaluarse más de una vez (una por ruta en
// dev) y todas las copias deben compartir el mismo contexto.
function internalSignupContext(): AsyncLocalStorage<boolean> {
  if (!globalForSignup.__zorroInternalSignup) {
    globalForSignup.__zorroInternalSignup = new AsyncLocalStorage<boolean>();
  }
  return globalForSignup.__zorroInternalSignup;
}

export function runInternalSignup<T>(fn: () => Promise<T>): Promise<T> {
  return internalSignupContext().run(true, fn);
}

function isInternalSignup(): boolean {
  return internalSignupContext().getStore() === true;
}

const RATE_LIMITED_PATHS = new Set(["/sign-in/email", "/sign-up/email"]);

/** Navegador donde esta cuenta ya entró: sus intentos no se mezclan con los de extraños. */
const DEVICE_COOKIE = "crm_device";
const DEVICE_COOKIE_MAX_AGE = 180 * 24 * 60 * 60;

/** ¿Hay buzón para los correos de acceso (verificar, recuperar contraseña)? */
export function authMailConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.AUTH_SMTP_HOST && env.AUTH_SMTP_USER && env.AUTH_SMTP_PASSWORD && env.AUTH_SMTP_FROM);
}

async function sendAuthMail(mail: { to: string; subject: string; text: string; html: string }) {
  const env = getEnv();
  const nodemailer = await import("nodemailer");
  const transporter = nodemailer.createTransport({
    host: env.AUTH_SMTP_HOST,
    port: env.AUTH_SMTP_PORT,
    secure: env.AUTH_SMTP_PORT === 465,
    auth: { user: env.AUTH_SMTP_USER, pass: env.AUTH_SMTP_PASSWORD },
  });
  await transporter.sendMail({ from: env.AUTH_SMTP_FROM, ...mail });
}

function createAuth() {
  const env = getEnv();
  const extraOrigins = (process.env.TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  // Verificación de email SOLO si hay SMTP configurado. Exigirla sin SMTP
  // dejaría a todo usuario nuevo fuera sin forma de verificar — el guard es
  // de activación progresiva, no un martillo.
  const smtpConfigured = authMailConfigured();
  return betterAuth({
    baseURL: env.APP_BASE_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: extraOrigins,
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        organization: schema.organization,
        member: schema.member,
        invitation: schema.invitation,
      },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: smtpConfigured,
      minPasswordLength: 8,
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        await revokeExternalAccess(user.id);
      },
      ...(smtpConfigured
        ? {
            sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => {
              await sendAuthMail({
                to: user.email,
                subject: "Restablece tu contraseña",
                text: `Elige una contraseña nueva abriendo este enlace (vence en una hora):\n\n${url}\n\nSi no lo pediste, ignora este correo.`,
                html: `<p>Elige una contraseña nueva. El enlace vence en una hora.</p><p><a href="${url}">Restablecer contraseña</a></p><p>Si no lo pediste, ignora este correo.</p>`,
              });
            },
          }
        : {}),
    },
    // Better Auth cuenta por IP y, sin una, a todas las visitas juntas: tres
    // personas entrando a la vez se bloqueaban entre sí. El login ya lleva su
    // propio límite en el gancho de abajo.
    rateLimit: { customRules: { "/sign-in/email": false } },
    ...(smtpConfigured
      ? {
          emailVerification: {
            sendOnSignUp: true,
            // Las cuentas creadas antes de configurar el buzón no están verificadas:
            // sin este correo al intentar entrar quedarían fuera sin salida.
            sendOnSignIn: true,
            autoSignInAfterVerification: true,
            sendVerificationEmail: async ({ user, url }: { user: { email: string }; url: string }) => {
              await sendAuthMail({
                to: user.email,
                subject: "Verifica tu correo electrónico",
                text: `Confirma tu correo abriendo este enlace:\n\n${url}`,
                html: `<p>Confirma tu correo electrónico para activar tu cuenta.</p><p><a href="${url}">Verificar correo</a></p>`,
              });
            },
          },
        }
      : {}),
    plugins: [
      organization({
        creatorRole: "owner",
        // Sus rutas no se atienden desde fuera (server/auth/public-routes.ts);
        // este guard es la segunda barrera. Sin él, un miembro de un negocio crea un tenant propio
        // y sin sembrar (embudo, canales y perfil de agente ausentes), saltando
        // el control de quien opera la instancia. El alta legítima sigue por
        // Ajustes → Equipo, que escribe la organización sembrada directamente.
        allowUserToCreateOrganization: async (user) => isInstanceOwner(user.id),
      }),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Rate limit en login/registro (FR-062): 10 / 10 min → 429.
        // El alta de equipo la hace alguien ya autenticado: contarla aquí la
        // bloqueaba cuando un extraño agotaba el límite del registro.
        if (RATE_LIMITED_PATHS.has(ctx.path) && !isInternalSignup()) {
          const ip = ctx.headers ? requestClientKeyFromHeaders(ctx.headers) : "unknown";
          const device = (await ctx.getSignedCookie(DEVICE_COOKIE, env.BETTER_AUTH_SECRET)) || null;
          const result = await checkDistributedRateLimit(
            authRateLimitKey(ctx.path, ip, ctx.body?.email, device),
            AUTH_RATE_LIMIT
          );
          if (!result.allowed) {
            throw new APIError("TOO_MANY_REQUESTS", {
              message: "Demasiados intentos; espera unos minutos",
            });
          }
        }
        // Registro público cerrado tras la primera organización (FR-060). Con
        // `ALLOW_SIGNUP=true` se reabre y cada alta nueva pasa a ser OTRO
        // negocio: la sesión sin membresía aterriza en /crear-negocio, no en el
        // negocio que ya existía.
        if (ctx.path === "/sign-up/email") {
          if (!isInternalSignup() && !(await isPublicSignupAllowed())) {
            throw new APIError("FORBIDDEN", {
              message: "El registro público está cerrado en esta instancia",
            });
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const email = ctx.context.newSession?.user.email;
        if (ctx.path !== "/sign-in/email" || !email) return;
        await ctx.setSignedCookie(
          DEVICE_COOKIE,
          `${accountHash(email)}.${randomBytes(12).toString("hex")}`,
          env.BETTER_AUTH_SECRET,
          {
            path: "/",
            httpOnly: true,
            sameSite: "lax",
            secure: env.APP_BASE_URL.startsWith("https://"),
            maxAge: DEVICE_COOKIE_MAX_AGE,
          }
        );
      }),
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await onUserCreated(user.id, user.name);
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const organizationId = await resolveActiveOrganizationId(
              session.userId
            );
            return {
              data: { ...session, activeOrganizationId: organizationId },
            };
          },
          after: async (session) => {
            // El alta de un compañero abre una sesión interna que nadie usa.
            if (!isInternalSignup()) await recordSignIn(session as Parameters<typeof recordSignIn>[0]);
          },
        },
      },
    },
  });
}

type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { __zorroAuth?: Auth };

export function getAuth(): Auth {
  if (!globalForAuth.__zorroAuth) globalForAuth.__zorroAuth = createAuth();
  return globalForAuth.__zorroAuth;
}
