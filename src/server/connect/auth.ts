import { createHash, randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { eq, and, isNull, or, gt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { encryptSecret, decryptSecret } from "@/lib/crypto";
import {
  CONNECT_PERMISSIONS,
  type ConnectPermission,
  CONNECT_EVENTS,
  type ConnectEvent,
} from "@/lib/connect/contract";
import { validateWebhookUrl } from "@/server/webhooks/url";
import { parseConnectionKey } from "@/lib/connect/connection-key";
import { requestClientKey } from "@/lib/http/body";
import { checkDistributedRateLimit, CONNECT_AUTH_RATE_LIMIT } from "@/lib/rate-limit";

export type ConnectAuth = {
  organizationId: string;
  integrationId: string;
  integrationName: string;
  permissions: Set<string>;
  keyId: string;
  siteUrl: string;
};

export async function checkConnectRateLimit(request: Request): Promise<boolean> {
  const result = await checkDistributedRateLimit(
    `connect:${new URL(request.url).pathname}:${requestClientKey(request)}`,
    CONNECT_AUTH_RATE_LIMIT
  );
  return result.allowed;
}

/**
 * Credenciales por integración. El flujo estándar usa SOLO API Key: el
 * API Secret queda reservado para integraciones legadas que lo requieran.
 * El secreto de firma se genera internamente y nunca se comparte con el sitio.
 */
export async function createCredentials(opts?: { withSecret?: boolean }) {
  const apiKey = `lmk_live_${randomBytes(24).toString("base64url")}`;
  const apiSecret = opts?.withSecret ? `lms_${randomBytes(32).toString("base64url")}` : null;
  const webhookSecret = `lmw_${randomBytes(32).toString("base64url")}`;
  return {
    apiKey,
    apiSecret,
    webhookSecret,
    apiKeyHash: hashSecret(apiKey),
    apiSecretHash: apiSecret ? hashSecret(apiSecret) : null,
  };
}

export function hashSecret(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function signWebhook(secret: string, payload: string, timestamp: string): string {
  const mac = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  return `sha256=${mac}`;
}

export function verifyWebhookSignature(
  secret: string,
  payload: string,
  timestamp: string,
  signature: string,
  toleranceMs = 300_000
): boolean {
  const ts = Number(timestamp);
  const tsMs = ts < 1e12 ? ts * 1000 : ts;
  if (!Number.isFinite(ts) || Math.abs(Date.now() - tsMs) > toleranceMs) return false;
  const expected = Buffer.from(signWebhook(secret, payload, timestamp));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/** Autentica una key y devuelve la intersección real de permisos vigentes. */
export async function authenticateApiKey(
  apiKey: string | null,
  apiSecret: string | null
): Promise<ConnectAuth | null> {
  if (!apiKey) return null;
  // El plugin anterior guarda la clave de conexión completa en el campo de API
  // Key. Se acepta para no exigirle al sitio una actualización del plugin.
  const parsedKey = apiKey.startsWith("lmk1.") ? parseConnectionKey(apiKey) : null;
  const rawKey = parsedKey?.k ?? apiKey;
  if (!rawKey.startsWith("lmk_")) return null;
  const db = getDb();
  const keys = await db
    .select()
    .from(schema.connectApiKey)
    .where(
      and(
        eq(schema.connectApiKey.keyHash, hashSecret(rawKey)),
        isNull(schema.connectApiKey.revokedAt),
        or(
          isNull(schema.connectApiKey.expiresAt),
          gt(schema.connectApiKey.expiresAt, new Date())
        )
      )
    )
    .limit(1);
  const key = keys[0];
  if (!key) return null;
  if (key.secretHash && (!apiSecret || hashSecret(apiSecret) !== key.secretHash)) return null;

  const rows = await db
    .select()
    .from(schema.connectIntegration)
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        key.organizationId,
        eq(schema.connectIntegration.id, key.integrationId)
      )
    )
    .limit(1);
  const integration = rows[0];
  if (!integration || integration.status !== "activa") return null;

  const granted = new Set(
    (integration.permissions ?? []).filter((p): p is ConnectPermission =>
      (CONNECT_PERMISSIONS as readonly string[]).includes(p as string)
    )
  );
  const allowed = new Set(
    (key.permissions ?? []).filter((p): p is ConnectPermission => (granted as Set<string>).has(p))
  );

  await db
    .update(schema.connectApiKey)
    .set({ lastUsedAt: new Date() })
    .where(eq(schema.connectApiKey.id, key.id));

  return {
    organizationId: key.organizationId,
    integrationId: integration.id,
    integrationName: integration.name,
    permissions: allowed,
    keyId: key.id,
    siteUrl: integration.siteUrl,
  };
}

/**
 * El dominio se usa como señal de coherencia, NO como autorización: la
 * autoridad es la API Key validada en cada solicitud.El sitio declara su URL
 * y el CRM la compara con la registrada al crear la integración.
 */
export function siteMatches(declared: string | null, registered: string): boolean {
  if (!declared) return true;
  try {
    const declaredHost = new URL(declared.startsWith("http") ? declared : `https://${declared}`).hostname.toLowerCase();
    const registeredHost = new URL(registered).hostname.toLowerCase();
    return declaredHost === registeredHost || declaredHost === `www.${registeredHost}` || registeredHost === `www.${declaredHost}`;
  } catch {
    return false;
  }
}

/** Normaliza y valida una lista de permisos contra el catálogo real. */
export function normalizePermissions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value.filter((p): p is string =>
      typeof p === "string" && (CONNECT_PERMISSIONS as readonly string[]).includes(p)
    )
  )];
}

export function normalizeEvents(value: unknown): ConnectEvent[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value.filter((p): p is ConnectEvent =>
      typeof p === "string" && (CONNECT_EVENTS as readonly string[]).includes(p as ConnectEvent)
    )
  )];
}

export function normalizeFields(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((p): p is string => typeof p === "string" && /^[a-zA-Z][a-zA-Z0-9_]{0,48}$/.test(p)))];
}

export function parseDomain(value: string): URL {
  const url = new URL(value.startsWith("http") ? value : `https://${value}`);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Dominio no válido");
  if (url.username || url.password) throw new Error("El dominio no puede incluir credenciales");
  return url;
}

export async function saveWebhookSecret(
  organizationId: string,
  integrationId: string,
  secret: string
): Promise<void> {
  const enc = encryptSecret(secret);
  await getDb()
    .update(schema.connectIntegration)
    .set({
      webhookSecretCipher: enc.cipher,
      webhookSecretIv: enc.iv,
      webhookSecretTag: enc.tag,
      updatedAt: new Date(),
    })
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        organizationId,
        eq(schema.connectIntegration.id, integrationId)
      )
    );
}

export async function getWebhookSecret(
  organizationId: string,
  integrationId: string
): Promise<string | null> {
  const rows = await getDb()
    .select()
    .from(schema.connectIntegration)
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        organizationId,
        eq(schema.connectIntegration.id, integrationId)
      )
    )
    .limit(1);
  const row = rows[0];
  if (!row?.webhookSecretCipher || !row.webhookSecretIv || !row.webhookSecretTag) return null;
  try {
    return decryptSecret({
      cipher: row.webhookSecretCipher,
      iv: row.webhookSecretIv,
      tag: row.webhookSecretTag,
    });
  } catch {
    return null;
  }
}

export async function validateWebhookUrlForConnect(value: string): Promise<URL> {
  return validateWebhookUrl(value);
}

export { encryptSecret };
