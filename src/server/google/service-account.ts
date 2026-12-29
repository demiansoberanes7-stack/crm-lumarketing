import { providerFetch } from "@/server/providers/fetch";
import { createPrivateKey, createSign } from "node:crypto";
import { getEnv } from "@/lib/env";
import { classifyGoogleError, type GoogleFailure } from "@/lib/google-services";

/** Ocupa el lugar del ID de cliente en `google_connection` cuando la conexión viene de un archivo JSON. */
export const SERVICE_ACCOUNT_CLIENT = "service_account";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const TIMEOUT_MS = 15_000;
const LIFETIME_S = 3600;

export type ServiceAccountKey = { client_email: string; private_key: string };

/** Lee el archivo que da Google Cloud. Solo toma correo y clave: ninguna dirección que venga dentro se usa. */
export function readServiceAccountFile(text: string): { key: ServiceAccountKey } | { problem: string } {
  let file: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, "").trim());
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("no es un objeto");
    file = parsed as Record<string, unknown>;
  } catch { return { problem: "Ese archivo no es un JSON completo. Descárgalo otra vez de Google Cloud y cárgalo sin cambiarlo." }; }
  if (file.web || file.installed) return { problem: "Ese JSON es del ID de cliente, el que usa el botón «Conectar». Aquí va el de la cuenta de servicio: Google Cloud → Cuentas de servicio → Claves → Agregar clave → JSON." };
  const { client_email: email, private_key: privateKey } = file;
  if (file.type !== "service_account" || typeof email !== "string" || typeof privateKey !== "string") return { problem: "Ese JSON no es de una cuenta de servicio. En Google Cloud: Cuentas de servicio → Claves → Agregar clave → JSON." };
  if (email.length > 250 || !/^[^@\s]+@[^@\s]+\.gserviceaccount\.com$/.test(email)) return { problem: "El correo del archivo no es de una cuenta de servicio de Google." };
  try {
    if (createPrivateKey(privateKey).asymmetricKeyType !== "rsa") throw new Error("no es RSA");
  } catch { return { problem: "La clave del archivo está incompleta. Carga el archivo tal como lo descargaste." }; }
  return { key: { client_email: email.toLowerCase(), private_key: privateKey } };
}

/** Comprobante firmado con la clave del archivo (RS256), sin librerías. */
export function signServiceJwt(key: ServiceAccountKey, scope: string): string {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const content = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iss: key.client_email, scope, aud: TOKEN_URL, iat: now, exp: now + LIFETIME_S })}`;
  return `${content}.${createSign("RSA-SHA256").update(content).sign(key.private_key).toString("base64url")}`;
}

/** Cambia la clave del archivo por un permiso temporal. */
export async function serviceAccountToken(key: ServiceAccountKey, scope: string): Promise<{ token: string; expiresIn: number } | { failure: GoogleFailure }> {
  const response = await providerFetch("google_oauth", `${getEnv().GOOGLE_OAUTH_BASE_URL}/token`, {
    method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signServiceJwt(key, scope) }).toString(),
  }).catch(() => null);
  if (!response) return { failure: "temporary" };
  const data = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null;
  if (response.ok && data?.access_token) return { token: data.access_token, expiresIn: data.expires_in ?? LIFETIME_S };
  const failure = classifyGoogleError(response.status, data);
  // Con un archivo no hay app que configurar: si Google no lo reconoce, el archivo ya no sirve.
  return { failure: failure === "config" ? "needs_reauth" : failure };
}
