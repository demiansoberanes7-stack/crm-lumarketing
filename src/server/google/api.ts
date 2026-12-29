import { providerFetch } from "@/server/providers/fetch";
import { classifyGoogleError, isRetryable, type GoogleService } from "@/lib/google-services";
import { accessToken, GoogleError } from "./connections";

const HOSTS = { data: "https://analyticsdata.googleapis.com", admin: "https://analyticsadmin.googleapis.com", search: "https://www.googleapis.com", ads: "https://googleads.googleapis.com", manager: "https://datamanager.googleapis.com" } as const;
const TIMEOUT_MS = 30_000;
/** En las pruebas, todas las APIs las atiende un servidor local. */
const base = (host: keyof typeof HOSTS) => { const mock = process.env.GOOGLE_APIS_BASE_URL?.replace(/\/+$/, ""); return mock ? `${mock}/${host}` : HOSTS[host]; };

export type GoogleTarget = { organizationId: string; connectionId: string; service: GoogleService; /** Conectada con archivo JSON: cambia qué se le pide a la persona. */ file?: boolean };

/** Única puerta a las APIs: permiso vigente, un reintento cuando sirve de algo, y errores que dicen qué hacer. */
export async function googleApi<T>(target: GoogleTarget, host: keyof typeof HOSTS, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  let stale: string | undefined;
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken(target.organizationId, target.connectionId, target.service, stale);
    const response = await providerFetch(host === "ads" || host === "manager" ? "google_ads" : "google_analytics", base(host) + path, {
      method: body ? "POST" : "GET", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { ...headers, authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
    }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as T | null;
    if (response?.ok && data) return data;
    const failure = response ? classifyGoogleError(response.status, data as Parameters<typeof classifyGoogleError>[1]) : "temporary";
    if (attempt === 0 && response?.status === 401) { stale = token; continue; }
    if (attempt === 0 && isRetryable(failure)) { await new Promise((resolve) => setTimeout(resolve, 600)); continue; }
    throw new GoogleError(failure, target.file);
  }
}
