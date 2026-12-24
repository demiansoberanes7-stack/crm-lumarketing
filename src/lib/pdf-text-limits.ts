/**
 * Máximo de caracteres de los textos que se imprimen en un PDF.
 *
 * Cada número sale de medir la fuente del documento contra la caja donde va el
 * texto, con el peor caso legible (TODO EN MAYÚSCULAS); lo comprueba
 * `tests/unit/pdf-text-limits.test.ts`. Si cambias el diseño de un PDF, corre
 * esa prueba: es la que dice si el límite sigue siendo cierto.
 *
 * El límite es para lo que se escribe a partir de ahora. Un documento guardado
 * antes puede pasarse: se abre, se guarda y se imprime completo (los PDF saltan
 * de renglón y de hoja); lo único que no se permite es alargarlo más.
 */
export const PDF_TEXT_LIMITS = {
  /** Partida de cotización o de proyecto: hasta 4 renglones de su columna. */
  itemName: 100,
  itemDescription: 250,
  /** Media página de ancho, al lado de los datos del cliente. */
  quoteNotes: 500,
  quotePaymentConditions: 300,
  /** Dos renglones del título del expediente. */
  projectName: 100,
  projectDescription: 1200,
  /** Un renglón de la banda de color, junto a «Completado». */
  stepLabel: 70,
  stepText: 150,
  stepLongText: 1000,
  taskTitle: 100,
  taskDescription: 1000,
  /** Dos renglones en la ficha. */
  productName: 100,
  productShortDescription: 300,
  /** Una hoja de la ficha técnica. */
  productDescription: 2900,
  productAmenities: 300,
  flyerTagline: 50,
  offerMessage: 800,
  fichaHeader: 60,
  fichaSubtitle: 80,
  fichaCta: 80,
  fichaFooter: 100,
  fichaNotice: 300,
  companyName: 80,
  companyAddress: 160,
  companyEmail: 100,
  companyWebsite: 80,
  personName: 80,
  /** Columnas de la tabla del balance. */
  financeConcept: 100,
  financeReference: 60,
  financeNotes: 150,
  contractAddress: 160,
  contractText: 120,
  contractLongText: 2000,
} as const;

export type LimitedText = {
  /** Cómo se llama el campo en pantalla: «El título». */
  label: string;
  value: string | null | undefined;
  max: number;
  /** Lo que ya estaba guardado, si se está editando. */
  previous?: string | null;
};

/**
 * Mensaje del primer texto que se pasa de su límite, o `null` si todos caben.
 * Un texto que ya venía largo se acepta mientras no crezca.
 */
export function textOverLimit(texts: readonly LimitedText[]): string | null {
  for (const { label, value, max, previous } of texts) {
    if (!value || value.length <= Math.max(max, previous?.length ?? 0)) continue;
    return `${label} admite máximo ${max} caracteres para que quepa en el PDF (lleva ${value.length}).`;
  }
  return null;
}

/** Recorta en la última palabra completa que cabe. Solo para textos sugeridos. */
export function shortenText(value: string, max: number): string {
  const text = value.trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.|-]+$/, "")}…`;
}
