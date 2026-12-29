import { providerFetch } from "@/server/providers/fetch";
import { createHash, randomBytes } from "node:crypto";
import { getEnv } from "@/lib/env";
import { sealSecret } from "@/lib/crypto";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { encryptSecret } from "@/lib/crypto";
import { scopesFor, type GoogleService } from "@/lib/google-services";
import { resolveGoogleApp } from "@/server/agenda/google-app";
import { googleOAuthRedirectUri, type GoogleOAuthPending } from "@/server/agenda/google-oauth";
import { connectionById, connectionServices, GoogleError, saveConnection } from "./connections";

const TTL_MS = 10 * 60_000;

/**
 * Abre el permiso de Google para un servicio, con la misma app y la misma
 * dirección de retorno que Calendar. Con `connectionId` se agrega a esa cuenta:
 * se piden los permisos que ya tiene en uso más el nuevo.
 */
export async function startServiceOAuth(input: { organizationId: string; userId: string; service: GoogleService; connectionId?: string | null }): Promise<string> {
  const app = await resolveGoogleApp(input.organizationId);
  if (!app) throw new GoogleError("config");
  const account = input.connectionId ? await connectionById(input.organizationId, input.connectionId) : null;
  if (input.connectionId && !account) throw new GoogleError("not_found");
  const scopes = scopesFor([...(account ? await connectionServices(input.organizationId, account.id) : []), input.service]);
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const secret = encryptSecret(app.clientSecret);
  await getDb().insert(schema.googleOauthState).values({
    id: newId("googleOauthState"), organizationId: input.organizationId, userId: input.userId, state, clientId: app.clientId,
    clientSecretCipher: secret.cipher, clientSecretIv: secret.iv, clientSecretTag: secret.tag,
    service: input.service, verifier: sealSecret(verifier), scopes: scopes.join(" "), expiresAt: new Date(Date.now() + TTL_MS),
  });
  const url = new URL(`${getEnv().GOOGLE_ACCOUNTS_BASE_URL}/o/oauth2/v2/auth`);
  url.search = new URLSearchParams({
    client_id: app.clientId, redirect_uri: googleOAuthRedirectUri(), response_type: "code", scope: scopes.join(" "), access_type: "offline", state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    // Solo se llega aquí para dar un permiso nuevo o recuperar uno perdido: Google
    // lo pregunta de todos modos, y así entrega la clave para renovarlo.
    prompt: account ? "consent" : "consent select_account", ...(account ? { login_hint: account.email } : {}),
  }).toString();
  return url.toString();
}

type Tokens = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string; error?: string };

/**
 * Quién autorizó. Llega de Google por la misma conexión segura del canje, así que
 * basta revisar emisor, destinatario y vigencia (OpenID Connect Core 3.1.3.7).
 */
export function readIdentity(idToken: string | undefined, clientId: string, now = Date.now()): { sub: string; email: string } | null {
  try {
    const claims = JSON.parse(Buffer.from(idToken!.split(".")[1]!, "base64url").toString()) as { iss?: string; aud?: string; exp?: number; sub?: string; email?: string; email_verified?: boolean };
    const valid = ["https://accounts.google.com", "accounts.google.com"].includes(claims.iss ?? "") && claims.aud === clientId && (claims.exp ?? 0) * 1000 > now && claims.sub && claims.email && claims.email_verified === true;
    return valid ? { sub: claims.sub!, email: claims.email!.toLowerCase() } : null;
  } catch { return null; }
}

export async function finishServiceOAuth(input: { organizationId: string; userId: string; code: string; pending: GoogleOAuthPending & { service: GoogleService; verifier: string } }): Promise<string> {
  const { pending } = input;
  const response = await providerFetch("google_oauth", `${getEnv().GOOGLE_OAUTH_BASE_URL}/token`, {
    method: "POST", signal: AbortSignal.timeout(20_000), headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code: input.code, client_id: pending.clientId, client_secret: pending.clientSecret, redirect_uri: googleOAuthRedirectUri(), grant_type: "authorization_code", code_verifier: pending.verifier }).toString(),
  }).catch(() => null);
  if (!response) throw new GoogleError("temporary");
  const tokens = (await response.json().catch(() => null)) as Tokens | null;
  if (!response.ok || !tokens?.access_token) throw new GoogleError(response.status >= 500 ? "temporary" : tokens?.error === "invalid_client" ? "config" : "needs_reauth");
  const identity = readIdentity(tokens.id_token, pending.clientId);
  if (!identity) throw new GoogleError("config");
  // Se guarda lo que Google concedió, no lo que se pidió: la persona puede desmarcar casillas.
  return saveConnection({ organizationId: input.organizationId, userId: input.userId, clientId: pending.clientId, ...identity, scopes: tokens.scope ?? "", refreshToken: tokens.refresh_token ?? null, accessToken: tokens.access_token, expiresIn: tokens.expires_in ?? 3600, service: pending.service });
}
