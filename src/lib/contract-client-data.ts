import { z } from "zod";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { parseMoneyToCents } from "@/lib/money";

/**
 * Datos del contrato que se capturan en «Editar cliente» y no tienen columna
 * propia. Cada clave es la misma que usa la plantilla
 * (`server/contratos/plantilla-corretaje.ts`); los datos civiles y fiscales
 * (RFC, domicilio, nacimiento…) siguen en sus columnas de `contact`.
 */
export const CONTRACT_DATA_LIMITS = {
  REPRESENTANTE_COMPRADOR: PDF_TEXT_LIMITS.personName,
  EMPRESA: PDF_TEXT_LIMITS.contractText,
  INMUEBLE: PDF_TEXT_LIMITS.contractText,
  MONTO: 40,
  MONEDA: 10,
  ENGANCHE: 40,
  SALDO: 40,
  FECHA_LIMITE: 10,
  VIGENCIA: 10,
  CIUDAD: PDF_TEXT_LIMITS.contractText,
  ESTADO_JURISDICCION: PDF_TEXT_LIMITS.contractText,
  FECHA_FIRMA: 10,
  TESTIGO_UNO: PDF_TEXT_LIMITS.personName,
  TESTIGO_DOS: PDF_TEXT_LIMITS.personName,
  CLAUSULAS_ADICIONALES: PDF_TEXT_LIMITS.contractLongText,
  ANEXOS: PDF_TEXT_LIMITS.contractLongText,
} as const;

export type ContractDataKey = keyof typeof CONTRACT_DATA_LIMITS;
export type ContractData = Partial<Record<ContractDataKey, string>>;

const KEYS = Object.keys(CONTRACT_DATA_LIMITS) as ContractDataKey[];

/** Reemplaza el conjunto completo; los campos vacíos no se guardan. */
export const contractDataSchema = z
  .strictObject(
    Object.fromEntries(
      KEYS.map((key) => [key, z.string().trim().max(CONTRACT_DATA_LIMITS[key]).optional()])
    ) as Record<ContractDataKey, z.ZodOptional<z.ZodString>>
  )
  .transform(cleanContractData);

export function cleanContractData(data: ContractData): ContractData {
  const clean: ContractData = {};
  for (const key of KEYS) {
    const value = data[key]?.trim();
    if (value) clean[key] = value;
  }
  return clean;
}

export type ContractContact = {
  name: string;
  phone: string | null;
  notes?: string | null;
  rfc?: string | null;
  address?: string | null;
  birthDate?: string | null;
  birthPlace?: string | null;
  occupation?: string | null;
  maritalStatus?: string | null;
  contractData?: ContractData | null;
};

/** Todo lo que el contrato toma del cliente, con las claves de la plantilla. */
export function contractFieldsFromContact(contact: ContractContact): Record<string, string> {
  // Las fichas anteriores a estos campos guardaban RFC y domicilio en las notas.
  const notes = contact.notes ?? "";
  const rfc = contact.rfc || notes.match(/\bRFC[:\s]*([A-ZÑ&0-9]{12,13})\b/i)?.[1] || "";
  const address = contact.address
    || notes.split(/\n/).find((line) => /direcci[oó]n|domicilio/i.test(line))?.replace(/^[^:：-]*[：:-]\s*/, "")
    || "";
  const data = contact.contractData ?? {};
  return {
    ...Object.fromEntries(KEYS.map((key) => [key, data[key] ?? ""])),
    COMPRADOR: contact.name,
    TELEFONO: contact.phone ?? "",
    RFC_COMPRADOR: rfc,
    DOMICILIO: address,
    NACIMIENTO: contact.birthDate?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? "",
    LUGAR_NACIMIENTO: contact.birthPlace ?? "",
    OCUPACION: contact.occupation ?? "",
    ESTADO_CIVIL: contact.maritalStatus ?? "",
  };
}

function balance(amount: string | undefined, downPayment: string | undefined): string | null {
  const total = parseMoneyToCents(amount ?? "");
  const paid = parseMoneyToCents(downPayment ?? "");
  if (total === null || paid === null || paid < 0 || paid > total) return null;
  return ((total - paid) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Cambia un dato y, si es el monto o el enganche, recalcula el saldo. Un saldo
 * escrito a mano (distinto del calculado) se respeta.
 */
export function updateContractData(data: ContractData, key: ContractDataKey, value: string): ContractData {
  const next = { ...data, [key]: value };
  if (key !== "MONTO" && key !== "ENGANCHE") return next;
  const automatic = !data.SALDO?.trim() || data.SALDO === balance(data.MONTO, data.ENGANCHE);
  if (automatic) next.SALDO = balance(next.MONTO, next.ENGANCHE) ?? "";
  return next;
}
