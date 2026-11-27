import { decryptSecret, encryptSecret, type EncryptedValue } from "@/lib/crypto";

/**
 * Cifrado de campos sensibles (RFC/CURP) con AES-256-GCM.
 * Cada campo se guarda como cipher/iv/tag; nunca en claro.
 */
export function encryptField(plain: string | null | undefined): EncryptedValue | null {
  if (plain === null || plain === undefined) return null;
  const trimmed = plain.trim();
  if (trimmed === "") return null;
  return encryptSecret(trimmed);
}

export function decryptField(value: EncryptedValue | null): string | null {
  if (!value) return null;
  return decryptSecret(value);
}

/** Enmascara un identificador conservando solo sus últimos cuatro caracteres. */
export function maskIdentifier(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length <= 4) return "*".repeat(trimmed.length);
  return `***${trimmed.slice(-4)}`;
}
