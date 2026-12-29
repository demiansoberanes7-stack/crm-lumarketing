import { createHash } from "node:crypto";
import { normalizeLeadPhone } from "@/lib/global-channel/lead";

/** Teléfono y correo como los pide Meta: normalizados y en SHA-256. "" = no hay dato. */
export type AudienceKey = [phone: string, email: string];

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export function audienceKey(phone: string | null | undefined, email: unknown): AudienceKey | null {
  const digits = normalizeLeadPhone(phone ?? "");
  const mail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const key: AudienceKey = [/^\d{11,15}$/.test(digits) ? sha256(digits) : "", /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? sha256(mail) : ""];
  return key[0] || key[1] ? key : null;
}

/** Qué falta mandar y qué hay que retirar para que Meta tenga exactamente `wanted`. */
export function audienceChanges(sent: AudienceKey[], wanted: AudienceKey[]): { add: AudienceKey[]; remove: AudienceKey[] } {
  const id = (key: AudienceKey) => key.join("|");
  const [before, after] = [new Map(sent.map((key) => [id(key), key])), new Map(wanted.map((key) => [id(key), key]))];
  return { add: [...after].filter(([key]) => !before.has(key)).map(([, value]) => value), remove: [...before].filter(([key]) => !after.has(key)).map(([, value]) => value) };
}
