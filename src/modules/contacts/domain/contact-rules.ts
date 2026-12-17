import { normalizeMedium } from "./medium";
import { normalizeContactPhone, normalizeMx } from "./phone";

/**
 * Reglas puras de contacto: no tocan BD, HTTP, sesión ni proveedores.
 * Los mensajes y códigos conservan exactamente el contrato que ya devolvía
 * `src/server/contacts.ts`.
 */

export type ContactRuleError = {
  ok: false;
  code: "name" | "phone" | "medium";
  message: string;
};

export type ContactRuleResult<T> = ({ ok: true } & T) | ContactRuleError;

export function validateContactName(name: string, draft: boolean): ContactRuleResult<{ name: string }> {
  const trimmed = name.trim();
  if (!draft && !trimmed) {
    return { ok: false, code: "name", message: "Captura el nombre del cliente." };
  }
  return { ok: true, name: trimmed };
}

export function normalizeContactMedium(
  medium: unknown,
  mediumDetail: unknown,
  draft: boolean
): ContactRuleResult<{ medium: string | null; mediumDetail: string | null }> {
  const normalized = normalizeMedium({ medium, mediumDetail });
  if (!normalized.ok && !draft) {
    return { ok: false, code: "medium", message: normalized.error };
  }
  return normalized.ok
    ? { ok: true, medium: normalized.medium, mediumDetail: normalized.mediumDetail }
    : { ok: true, medium: null, mediumDetail: null };
}

/** Teléfono de alta: dígitos canónicos y `wa_identity` en formato Meta. */
export function normalizeContactPhoneForSave(
  raw: string | undefined,
  draft: boolean
): ContactRuleResult<{ phoneDigits: string; phone: string | null }> {
  const phoneDigits = normalizeContactPhone(raw ?? "");
  if (!draft && !/^\d{7,15}$/.test(phoneDigits)) {
    return {
      ok: false,
      code: "phone",
      message: "Captura el teléfono en dígitos con código de país.",
    };
  }
  return { ok: true, phoneDigits, phone: phoneDigits ? normalizeMx(phoneDigits) : null };
}

/** Teléfono al completar un borrador: exige número ya existente o el nuevo. */
export function normalizeDraftCompletionPhone(
  raw: string
): ContactRuleResult<{ phoneDigits: string; phone: string }> {
  const phoneDigits = normalizeContactPhone(raw);
  if (!/^\d{7,15}$/.test(phoneDigits)) {
    return {
      ok: false,
      code: "phone",
      message: "Captura un teléfono con código de país para completar el borrador.",
    };
  }
  return { ok: true, phoneDigits, phone: normalizeMx(phoneDigits) };
}

/** Cartera en la que cae la oportunidad según el estado comercial. */
export function pipelineForContact(isCustomer: boolean): "clientes" | "prospectos" {
  return isCustomer ? "clientes" : "prospectos";
}
