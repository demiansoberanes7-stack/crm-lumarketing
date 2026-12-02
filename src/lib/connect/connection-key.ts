/** Clave de conexión de un solo campo para Lumark Connect. */

const PREFIX = "lmk1.";

export type ConnectionKeyPayload = {
  v: 1;
  /** URL base del CRM, sin barra final. */
  u: string;
  /** API Key real que envía el plugin en X-API-Key. */
  k: string;
};

export function buildConnectionKey(crmUrl: string, apiKey: string): string {
  const payload: ConnectionKeyPayload = {
    v: 1,
    u: crmUrl.replace(/\/$/, ""),
    k: apiKey,
  };
  return PREFIX + Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function parseConnectionKey(value: string): ConnectionKeyPayload | null {
  if (!value.startsWith(PREFIX)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(value.slice(PREFIX.length), "base64url").toString("utf8")
    ) as Partial<ConnectionKeyPayload>;
    if (
      parsed.v !== 1 ||
      typeof parsed.u !== "string" ||
      typeof parsed.k !== "string" ||
      !parsed.u ||
      !parsed.k
    ) return null;
    return { v: 1, u: parsed.u.replace(/\/$/, ""), k: parsed.k };
  } catch {
    return null;
  }
}
