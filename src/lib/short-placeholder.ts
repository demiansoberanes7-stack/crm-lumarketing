/** Letras que caben en el buscador de un teléfono de 360 px junto a «Opciones». */
const FITS = 26;

/**
 * Texto de ayuda que cabe completo en el teléfono: deja los primeros datos de la
 * lista y quita los demás. «Buscar folio, cliente, estado o monto…» queda en
 * «Buscar folio o cliente…». El texto entero sigue en la etiqueta accesible.
 */
export function shortPlaceholder(text: string, fits = FITS): string {
  if (text.length <= fits) return text;
  const terms = text.replace(/…$/, "").split(/, | o /);
  for (let count = terms.length - 1; count > 1; count--) {
    const short = `${terms.slice(0, count - 1).join(", ")} o ${terms[count - 1]!.replace(/…$/, "")}…`;
    if (short.length <= fits) return short;
  }
  return `${terms[0]}…`;
}
