/** Clave de acceso al panel de un solo campo para WordPress Panel CRM. */

const PREFIX = "lmkp1.";

export type PanelKeyPayload = {
  v: 1;
  /** URL base del CRM, sin barra final. */
  u: string;
  /** Token de usuario que envía el plugin en X-Lumark-User-Token. */
  k: string;
};

export function buildPanelKey(crmUrl: string, userToken: string): string {
  const payload: PanelKeyPayload = {
    v: 1,
    u: crmUrl.replace(/\/$/, ""),
    k: userToken,
  };
  return PREFIX + Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function parsePanelKey(value: string): PanelKeyPayload | null {
  if (!value.startsWith(PREFIX)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(value.slice(PREFIX.length), "base64url").toString("utf8")
    ) as Partial<PanelKeyPayload>;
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
