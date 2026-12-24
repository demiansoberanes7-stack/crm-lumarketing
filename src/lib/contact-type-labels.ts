/** Clave interna del tipo; lo que se ve es siempre la etiqueta del negocio. */
export type ContactType = "cliente" | "prospecto";

export type ContactTypeLabels = {
  cliente: string;
  prospecto: string;
};

export const DEFAULT_CONTACT_TYPE_LABELS: ContactTypeLabels = {
  cliente: "Cliente",
  prospecto: "Prospecto",
};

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
  };
}
