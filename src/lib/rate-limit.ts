/**
 * Limitación de tasa local para rutas internas y distribuida para superficies
 * públicas. El bucket distribuido vive en PostgreSQL para funcionar con varias
 * réplicas sin añadir Redis al núcleo.
 */

import { createHash } from "node:crypto";
import { eq, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

type Bucket = number[]; // timestamps (ms) de los intentos

const globalForRl = globalThis as unknown as {
  __zorroRateLimit?: Map<string, Bucket>;
};

function store(): Map<string, Bucket> {
  if (!globalForRl.__zorroRateLimit) {
    globalForRl.__zorroRateLimit = new Map();
  }
  return globalForRl.__zorroRateLimit;
}

export type RateLimitResult = { allowed: boolean; remaining: number };

export function checkRateLimit(
  key: string,
  opts: { windowMs: number; max: number },
  now: number = Date.now()
): RateLimitResult {
  const buckets = store();
  const cutoff = now - opts.windowMs;
  const bucket = (buckets.get(key) ?? []).filter((t) => t > cutoff);

  if (bucket.length >= opts.max) {
    buckets.set(key, bucket);
    return { allowed: false, remaining: 0 };
  }
  bucket.push(now);
  buckets.set(key, bucket);
  return { allowed: true, remaining: opts.max - bucket.length };
}

/** Solo para tests. */
export function resetRateLimit(): void {
  store().clear();
}

/** 10 intentos / 10 minutos en login y registro (FR-062). */
export const AUTH_RATE_LIMIT = { windowMs: 10 * 60 * 1000, max: 10 };

/**
 * A quién se le cuentan los intentos: a la IP, si el proxy la entrega
 * (`TRUST_PROXY_HEADERS`). Sin ella todas las visitas parecen la misma, y contar
 * juntas dejaba fuera a TODOS los negocios tras diez intentos de cualquiera; el
 * login se cuenta entonces por cuenta. Eso permitía a un extraño dejar fuera a
 * otra persona fallando diez veces con su correo: quien ya entró antes desde ese
 * navegador (`device`, cookie firmada) lleva su propia cuenta. El registro conserva el límite común: ahí
 * cada intento trae un correo distinto y contarlo por correo no limitaría nada.
 */
export function authRateLimitKey(path: string, ip: string, email: unknown, device?: string | null): string {
  if (path !== "/sign-in/email" || typeof email !== "string") return `${path}:${ip}`;
  const account = accountHash(email);
  if (device?.startsWith(`${account}.`)) return `${path}:device:${device}`;
  return ip !== "unknown" ? `${path}:${ip}` : `${path}:account:${account}`;
}

/** Con hash: ni la tabla de límites ni la cookie tienen por qué guardar correos. */
export function accountHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

/** Vuelve a cero los intentos de una cuenta: le acaban de poner contraseña nueva. */
export async function clearLoginAttempts(email: string): Promise<void> {
  await getDb()
    .delete(schema.rateLimitBucket)
    .where(eq(schema.rateLimitBucket.key, authRateLimitKey("/sign-in/email", "unknown", email)));
}

export async function checkDistributedRateLimit(
  key: string,
  opts: { windowMs: number; max: number },
  now = new Date()
): Promise<RateLimitResult> {
  const windowStartedAt = new Date(Math.floor(now.getTime() / opts.windowMs) * opts.windowMs);
  const expiresAt = new Date(windowStartedAt.getTime() + opts.windowMs);
  // `sql` crudo no aplica el códec de la columna: postgres.js recibe un Date y
  // falla en bytes.js. `sql.param` lo convierte al ISO que espera timestamp.
  const windowParam = sql.param(windowStartedAt, schema.rateLimitBucket.windowStartedAt);
  const expiresParam = sql.param(expiresAt, schema.rateLimitBucket.expiresAt);
  try {
    const result = await getDb().execute(sql`
      INSERT INTO "rate_limit_bucket" ("key", "window_started_at", "count", "expires_at")
      VALUES (${key}, ${windowParam}, 1, ${expiresParam})
      ON CONFLICT ("key") DO UPDATE SET
        "window_started_at" = CASE
          WHEN "rate_limit_bucket"."window_started_at" = ${windowParam}
            THEN "rate_limit_bucket"."window_started_at"
          ELSE ${windowParam}
        END,
        "count" = CASE
          WHEN "rate_limit_bucket"."window_started_at" = ${windowParam}
            THEN "rate_limit_bucket"."count" + 1
          ELSE 1
        END,
        "expires_at" = ${expiresParam}
      RETURNING "count"
    `);
    const rows = Array.isArray(result)
      ? result
      : ((result as { rows?: Array<{ count?: number }> }).rows ?? []);
    const count = Number(rows[0]?.count ?? opts.max + 1);
    return { allowed: count <= opts.max, remaining: Math.max(0, opts.max - count) };
  } catch (error) {
    // Una caída de la tabla no debe descartar webhooks legítimos; queda visible
    // en logs para corregir la infraestructura, pero el endpoint sigue vivo.
    console.error("[rate-limit] bucket distribuido no disponible:", error);
    return { allowed: true, remaining: opts.max };
  }
}

/** Borra los contadores cuya ventana ya terminó: solo ocupan espacio. */
export async function purgeExpiredRateLimits(now = new Date()): Promise<void> {
  await getDb().delete(schema.rateLimitBucket).where(lt(schema.rateLimitBucket.expiresAt, now));
}

const globalForPurge = globalThis as unknown as { __rateLimitPurge?: ReturnType<typeof setInterval> };

export async function startRateLimitPurge(): Promise<void> {
  if (globalForPurge.__rateLimitPurge) return;
  const run = () => purgeExpiredRateLimits().catch((error) => console.error("[rate-limit] limpieza:", error));
  globalForPurge.__rateLimitPurge = setInterval(run, 60 * 60_000);
  globalForPurge.__rateLimitPurge.unref?.();
  await run();
}

export const WEBHOOK_RATE_LIMIT = { windowMs: 60_000, max: 120 };

/** Intentos de autenticación Connect, incluidos los que presentan una key inválida. */
export const CONNECT_AUTH_RATE_LIMIT = { windowMs: 60_000, max: 60 };
