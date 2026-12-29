import { providerFetch } from "@/server/providers/fetch";
import { getEnv } from "@/lib/env";

/**
 * Conexión de los respaldos con la cuenta de Google de quien opera la instancia.
 *
 * OAuth de usuario y no cuenta de servicio: Google no da almacenamiento a las
 * cuentas de servicio, así que no pueden crear archivos en un Drive personal.
 *
 * Un solo permiso, `drive.file`: el CRM ve y toca ÚNICAMENTE lo que él mismo
 * crea (su carpeta y su hoja), nunca el resto del Drive.
 */
export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

export type GoogleOAuthClient = { clientId: string; clientSecret: string };
export type DriveCredential = GoogleOAuthClient & { refreshToken: string };

/** La conexión ya no sirve y reintentar no la arregla: hay que volver a conectar. */
export class GoogleReconnectError extends Error {
  constructor() {
    super("Google retiró el permiso del CRM. Vuelve a conectar la cuenta en Respaldos externos.");
  }
}

export function backupOAuthRedirectUri(): string {
  return `${getEnv().APP_BASE_URL.replace(/\/+$/, "")}/api/admin/backups/oauth/callback`;
}

export function backupConsentUrl(input: { clientId: string; state: string }): string {
  const url = new URL(`${getEnv().GOOGLE_ACCOUNTS_BASE_URL}/o/oauth2/v2/auth`);
  url.search = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: backupOAuthRedirectUri(),
    response_type: "code",
    scope: DRIVE_FILE_SCOPE,
    // Las dos juntas son lo que hace que Google entregue SIEMPRE refresh token.
    access_type: "offline",
    prompt: "consent",
    state: input.state,
  }).toString();
  return url.toString();
}

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
};

async function requestToken(params: Record<string, string>): Promise<{ ok: boolean; body: TokenResponse }> {
  const response = await providerFetch("google_oauth", `${getEnv().GOOGLE_OAUTH_BASE_URL}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json().catch(() => null)) as TokenResponse | null;
  return { ok: response.ok, body: body ?? {} };
}

export async function exchangeBackupAuthCode(client: GoogleOAuthClient, code: string): Promise<DriveCredential> {
  const { ok, body } = await requestToken({
    grant_type: "authorization_code",
    code,
    client_id: client.clientId,
    client_secret: client.clientSecret,
    redirect_uri: backupOAuthRedirectUri(),
  });
  if (!ok || !body.access_token) throw new Error("Google rechazó la autorización. Revisa el ID y el secreto del cliente.");
  // En la pantalla de Google la casilla del permiso se puede dejar sin marcar.
  if (body.scope && !body.scope.split(" ").includes(DRIVE_FILE_SCOPE)) {
    throw new Error("Falta el permiso de Drive. Repite la conexión y marca la casilla de Google Drive.");
  }
  if (!body.refresh_token) throw new Error("Google no entregó un permiso permanente. Repite la conexión.");
  return { ...client, refreshToken: body.refresh_token };
}

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

export async function getGoogleAccessToken(credential: DriveCredential): Promise<string> {
  const cached = tokenCache.get(credential.refreshToken);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const { ok, body } = await requestToken({
    grant_type: "refresh_token",
    refresh_token: credential.refreshToken,
    client_id: credential.clientId,
    client_secret: credential.clientSecret,
  });
  if (!ok && body.error === "invalid_grant") throw new GoogleReconnectError();
  if (!ok || !body.access_token) throw new Error("Google no devolvió un token de acceso.");
  tokenCache.clear();
  tokenCache.set(credential.refreshToken, {
    token: body.access_token,
    expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
  });
  return body.access_token;
}
