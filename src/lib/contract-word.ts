import { SECCIONES_CONTRATO } from "@/server/contratos/plantilla-corretaje";

/** Contratos propios en Word que se llenan solos: los datos van como {{COMPRADOR}}. */
export const WORD_TEMPLATE_MAX = 10;
export const WORD_TEMPLATE_MAX_BYTES = 5_000_000;
/** Cabe en lo que admite un contrato guardado. */
export const WORD_TEMPLATE_MAX_FIELDS = 55;
export const WORD_TEMPLATE_ID = /^ct_[a-f0-9]{16}$/;

export type WordField = { key: string; label: string; source: "cliente" | "negocio" | "contrato" | "propio"; type: "texto" | "fecha" | "area" };
export type WordTemplate = { id: string; name: string; updatedAt: string; fields: WordField[]; text: string };

const OWN: WordField[] = [{ key: "MONEDA", label: "Moneda", source: "contrato", type: "texto" }];
/** Los datos que el CRM ya sabe llenar. */
export const KNOWN_FIELDS: WordField[] = [
  ...SECCIONES_CONTRATO.flatMap((section) => section.campos.map((field) => ({
    key: field.clave, label: field.etiqueta, source: field.origen, type: field.tipo ?? "texto",
  } satisfies WordField))),
  ...OWN,
];
const BY_KEY = new Map(KNOWN_FIELDS.map((field) => [field.key, field]));

/** Otras formas naturales de escribir el mismo dato. */
const ALIASES: Record<string, string> = {
  CLIENTE: "COMPRADOR", NOMBRE: "COMPRADOR", NOMBRE_CLIENTE: "COMPRADOR", NOMBRE_DEL_CLIENTE: "COMPRADOR", NOMBRE_COMPLETO: "COMPRADOR",
  RFC: "RFC_COMPRADOR", RFC_CLIENTE: "RFC_COMPRADOR", RFC_DEL_CLIENTE: "RFC_COMPRADOR",
  DIRECCION: "DOMICILIO", DOMICILIO_CLIENTE: "DOMICILIO", DIRECCION_DEL_CLIENTE: "DOMICILIO", DOMICILIO_DEL_CLIENTE: "DOMICILIO",
  TELEFONO_CLIENTE: "TELEFONO", TELEFONO_DEL_CLIENTE: "TELEFONO", FECHA_DE_NACIMIENTO: "NACIMIENTO",
  NEGOCIO: "CORREDORA", RFC_NEGOCIO: "RFC_CORREDORA", RFC_DEL_NEGOCIO: "RFC_CORREDORA", REPRESENTANTE: "REPRESENTANTE_CORREDORA",
  DIRECCION_DEL_NEGOCIO: "DOMICILIO_CORREDORA", TELEFONO_DEL_NEGOCIO: "TELEFONOS_CORREDORA",
  PROPIEDAD: "INMUEBLE", PRECIO: "MONTO", PRECIO_TOTAL: "MONTO", MONTO_TOTAL: "MONTO", FECHA: "FECHA_FIRMA", FECHA_DE_FIRMA: "FECHA_FIRMA",
  TESTIGO_1: "TESTIGO_UNO", TESTIGO_2: "TESTIGO_DOS",
};

/** «{{ Número de lote }}» y «{{NUMERO_DE_LOTE}}» son el mismo dato. */
export function fieldKey(marker: string): string {
  const key = marker.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return ALIASES[key] ?? key;
}

export function wordField(marker: string): WordField | null {
  const key = fieldKey(marker);
  if (!key) return null;
  const known = BY_KEY.get(key);
  if (known) return known;
  const words = marker.replace(/[_\s]+/g, " ").trim().toLocaleLowerCase("es-MX");
  return { key, label: words.charAt(0).toLocaleUpperCase("es-MX") + words.slice(1), source: "propio", type: "texto" };
}

export const MARKER = /\{\{\s*([^{}]{1,80}?)\s*\}\}/g;

export function wordFieldsIn(text: string): WordField[] {
  const fields = new Map<string, WordField>();
  for (const [, marker] of text.matchAll(MARKER)) {
    const field = wordField(marker!);
    if (field && !fields.has(field.key)) fields.set(field.key, field);
  }
  return [...fields.values()];
}

/** Cómo se escribe un dato en el documento; sin dato queda a la vista que falta. */
export function wordValue(field: WordField, values: Record<string, string>): string {
  const raw = values[field.key]?.trim();
  if (!raw) return `[PENDIENTE: ${field.label.toLocaleUpperCase("es-MX")}]`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const date = new Date(`${raw}T12:00:00Z`);
    if (!Number.isNaN(date.getTime())) return date.toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }
  return raw;
}

export function fillText(text: string, values: Record<string, string>): string {
  return text.replace(MARKER, (whole, marker: string) => {
    const field = wordField(marker);
    return field ? wordValue(field, values) : whole;
  });
}
