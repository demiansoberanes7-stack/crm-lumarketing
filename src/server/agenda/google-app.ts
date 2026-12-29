import { providerFetch } from "@/server/providers/fetch";
import { eq } from "drizzle-orm";
import { sealSecret, unsealSecret } from "@/lib/crypto";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { getEnv } from "@/lib/env";
import { getBusinessGoogleCredentials } from "@/server/agenda/connectors/google-credentials";
import { googleOAuthRedirectUri } from "@/server/agenda/google-oauth";

/**
 * 015 — La app de Google Cloud de la instancia.
 *
 * Quien opera el CRM la registra UNA vez y desde entonces conectar un calendario
 * es pulsar un botón y elegir la cuenta: ningún negocio vuelve a ver un Client
 * ID. Las conexiones hechas antes con la app propia de un negocio guardan su
 * copia en `google_credentials` y siguen funcionando con ella.
 */
export type GoogleApp = { clientId: string; clientSecret: string };

const CONFIG_ID = "default";

export async function getInstanceGoogleApp(): Promise<GoogleApp | null> {
  const [row] = await getDb()
    .select()
    .from(schema.googleAppConfig)
    .where(eq(schema.googleAppConfig.id, CONFIG_ID))
    .limit(1);
  // `null` también si la llave de cifrado cambió: se vuelve a registrar.
  const clientSecret = row ? unsealSecret(row.clientSecret) : null;
  return row && clientSecret ? { clientId: row.clientId, clientSecret } : null;
}

/** Con qué app se pide el permiso: la de la instancia o, sin ella, la que ya usa el negocio. */
export async function resolveGoogleApp(organizationId: string): Promise<GoogleApp | null> {
  const app = await getInstanceGoogleApp();
  if (app) return app;
  const business = await getBusinessGoogleCredentials(organizationId);
  return business && { clientId: business.clientId, clientSecret: business.clientSecret };
}

/**
 * Pregunta a Google si reconoce la app, sin que nadie autorice nada: se intenta
 * canjear un código inventado. `invalid_grant` significa que la app es válida y
 * solo el código es falso; `invalid_client`, que los datos están mal.
 */
export async function checkGoogleApp(
  app: GoogleApp
): Promise<{ ok: true } | { ok: false; error: string }> {
  let error: string | undefined;
  try {
    const res = await providerFetch("google_oauth", `${getEnv().GOOGLE_OAUTH_BASE_URL}/token`, {
      method: "POST",
      signal: AbortSignal.timeout(20_000),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: "comprobacion",
        client_id: app.clientId,
        client_secret: app.clientSecret,
        redirect_uri: googleOAuthRedirectUri(),
        grant_type: "authorization_code",
      }).toString(),
    });
    if (res.status >= 500) throw new Error(`Google respondió ${res.status}`);
    error = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
  } catch {
    return { ok: false, error: "No se pudo contactar a Google. Inténtalo de nuevo en un momento." };
  }
  if (error === "invalid_client" || error === "unauthorized_client") {
    return {
      ok: false,
      error: "Google no reconoce esos datos. Copia de nuevo el ID y el secreto, completos y del mismo cliente.",
    };
  }
  if (error === "redirect_uri_mismatch") {
    return {
      ok: false,
      error: "Falta registrar en Google la dirección de retorno que aparece aquí. Agrégala, guarda y espera unos minutos.",
    };
  }
  return { ok: true };
}

export async function saveInstanceGoogleApp(actorUserId: string, app: GoogleApp): Promise<void> {
  const values = {
    clientId: app.clientId,
    clientSecret: sealSecret(app.clientSecret)!,
    updatedBy: actorUserId,
    updatedAt: new Date(),
  };
  const db = getDb();
  await db
    .insert(schema.googleAppConfig)
    .values({ id: CONFIG_ID, ...values })
    .onConflictDoUpdate({ target: schema.googleAppConfig.id, set: values });
  const [actor] = await db
    .select({ email: schema.user.email })
    .from(schema.user)
    .where(eq(schema.user.id, actorUserId))
    .limit(1);
  await db.insert(schema.instanceAdminAudit).values({
    id: newId("instanceAdminAudit"),
    actorUserId,
    actorEmail: actor?.email ?? "operador",
    action: "google_app.saved",
    metadata: { clientId: app.clientId },
  });
}
