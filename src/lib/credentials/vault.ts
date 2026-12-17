import {
  decryptSecret,
  encryptSecret,
  type EncryptedValue,
} from "@/lib/crypto";

/**
 * Servicio central de credenciales del servidor.
 *
 * Encapsula el cifrado en reposo (AES-256-GCM de `@/lib/crypto`) y el resumen
 * público seguro. Las credenciales completas solo existen en servidor: las
 * respuestas y logs usan `configured` + enmascarado (últimos 4), nunca el
 * valor completo. No rota ni reemplaza secretos activos: la rotación es un
 * procedimiento operativo documentado (ver CREDENTIALS.md).
 */
export type SealedSecret = EncryptedValue;

export function sealSecretValue(plain: string): SealedSecret {
  return encryptSecret(plain);
}

export function openSecretValue(value: SealedSecret): string {
  return decryptSecret(value);
}

/** Lectura tolerante: un valor ilegible se trata como "sin credencial". */
export function openSecretOrNull(
  value: SealedSecret | null | undefined
): string | null {
  if (!value?.cipher || !value.iv || !value.tag) return null;
  try {
    return decryptSecret(value);
  } catch {
    return null;
  }
}

export function sealCredentialsJson<T>(value: T): SealedSecret {
  return encryptSecret(JSON.stringify(value));
}

export function openCredentialsJson<T>(
  value: SealedSecret,
  fallback: () => T
): T {
  try {
    return JSON.parse(decryptSecret(value)) as T;
  } catch {
    return fallback();
  }
}

/** Últimos 4 caracteres ("" si no hay valor). Compatible con los helpers previos. */
export function secretLast4(value: string | null | undefined): string {
  return typeof value === "string" && value.length > 0 ? value.slice(-4) : "";
}

export function maskSecret(value: string | null | undefined): string | null {
  const last4 = secretLast4(value);
  return last4 ? `••••${last4}` : null;
}

/** Resumen que puede cruzar a cliente/logs sin revelar el secreto. */
export function publicSecretSummary(value: string | null | undefined): {
  configured: boolean;
  masked: string | null;
  last4: string;
} {
  const last4 = secretLast4(value);
  return {
    configured: last4.length > 0,
    masked: last4 ? `••••${last4}` : null,
    last4,
  };
}
