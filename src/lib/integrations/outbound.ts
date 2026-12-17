export type OutboundDeliveryResult = {
  ok: boolean;
  status: number | null;
  attempts: number;
  error: string | null;
};

export async function signHmacSha256(
  payload: string,
  secret: string
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

const PRIVATE_IPV4 = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/;

export function isUrlAllowed(
  value: string,
  options: { trustedHosts?: readonly string[]; allowHttp?: boolean } = {}
): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username || url.password || url.hash) return false;
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (options.trustedHosts?.includes(host)) return true;
  if (url.protocol !== "https:" && !(options.allowHttp && url.protocol === "http:")) return false;
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1") return false;
  return !PRIVATE_IPV4.test(host);
}

export async function fetchWithRetry(input: {
  url: string;
  body: string;
  headers: Record<string, string>;
  maxRetries?: number;
  delaysMs?: readonly number[];
  fetchImpl?: typeof fetch;
}): Promise<OutboundDeliveryResult> {
  const maxRetries = input.maxRetries ?? 0;
  const delays = input.delaysMs ?? [5000, 30000, 120000];
  const doFetch = input.fetchImpl ?? fetch;
  let lastError: string | null = null;
  let status: number | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await doFetch(input.url, {
        method: "POST",
        headers: input.headers,
        body: input.body,
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
      });
      status = response.status;
      if (response.ok) {
        return { ok: true, status, attempts: attempt + 1, error: null };
      }
      lastError = `HTTP ${response.status}: ${(await response.text().catch(() => "")).slice(0, 500)}`;
    } catch (error) {
      lastError = String(error);
    }
    if (attempt < maxRetries) {
      await new Promise((resolve) => setTimeout(resolve, delays[attempt] ?? 5000));
    }
  }

  return {
    ok: false,
    status,
    attempts: maxRetries + 1,
    error: lastError?.slice(0, 500) ?? null,
  };
}
