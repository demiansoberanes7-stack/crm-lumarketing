/** Claves internas del tipo, en el orden del desplegable; lo que se ve es siempre la etiqueta del negocio. */
export const CONTACT_TYPES = ["prospecto", "cliente", "renta"] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];

export type ContactTypeLabels = Record<ContactType, string>;

export const DEFAULT_CONTACT_TYPE_LABELS: ContactTypeLabels = {
  cliente: "Cliente",
  prospecto: "Prospecto",
  renta: "Renta",
};

/** Cada tipo tiene su propio pipeline de sistema. */
export const CONTACT_TYPE_PIPELINES = {
  prospecto: "prospectos",
  cliente: "clientes",
  renta: "renta",
} as const satisfies Record<ContactType, string>;

export function contactTypeForPipeline(pipeline: string | null | undefined): ContactType | null {
  return CONTACT_TYPES.find((type) => CONTACT_TYPE_PIPELINES[type] === pipeline) ?? null;
}

/** Lee un tipo guardado; lo desconocido cuenta como el tipo por defecto. */
export function toContactType(value: string | null | undefined): ContactType {
  return CONTACT_TYPES.find((type) => type === value) ?? "prospecto";
}

export function contactTypeOptions(labels: ContactTypeLabels): { value: ContactType; label: string }[] {
  return CONTACT_TYPES.map((value) => ({ value, label: labels[value] }));
}

function label(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  return value.trim().replace(/\s+/g, " ").slice(0, 50) || fallback;
}

export function normalizeContactTypeLabels(
  input: Partial<ContactTypeLabels> | null | undefined
): ContactTypeLabels {
  return {
    cliente: label(input?.cliente, DEFAULT_CONTACT_TYPE_LABELS.cliente),
    prospecto: label(input?.prospecto, DEFAULT_CONTACT_TYPE_LABELS.prospecto),
    renta: label(input?.renta, DEFAULT_CONTACT_TYPE_LABELS.renta),
  };
}
