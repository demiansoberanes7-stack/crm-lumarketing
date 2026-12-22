import { sign } from "node:crypto";

export type ServiceAccount = {
  client_email: string;
  private_key: string;
  token_uri?: string;
};

export function parseServiceAccount(raw: string): ServiceAccount | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof parsed.client_email !== "string" ||
      !parsed.client_email.includes("@") ||
      typeof parsed.private_key !== "string" ||
      !parsed.private_key.includes("BEGIN PRIVATE KEY")
    ) return null;
    const tokenUri = typeof parsed.token_uri === "string" ? parsed.token_uri : "https://oauth2.googleapis.com/token";
    if (!/^https:\/\/[a-z0-9.-]+\/token$/i.test(tokenUri)) return null;
    return { client_email: parsed.client_email, private_key: parsed.private_key, token_uri: tokenUri };
  } catch {
    return null;
  }
}

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

/** OAuth2 JWT (RS256) de cuenta de servicio; sin dependencias externas. */
export async function getGoogleAccessToken(
  account: ServiceAccount,
  scopes: readonly string[]
): Promise<string> {
  const key = `${account.client_email}:${scopes.join(" ")}`;
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64url(JSON.stringify({
    iss: account.client_email,
    scope: scopes.join(" "),
    aud: account.token_uri ?? "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const signature = sign("RSA-SHA256", Buffer.from(`${header}.${claim}`), account.private_key).toString("base64url");
  const assertion = `${header}.${claim}.${signature}`;

  const response = await fetch(account.token_uri ?? "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("Google rechazó la cuenta de servicio (OAuth2).");
  const body = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!body?.access_token) throw new Error("Google no devolvió un token de acceso.");
  const token = body.access_token;
  tokenCache.set(key, { token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 });
  return token;
}
