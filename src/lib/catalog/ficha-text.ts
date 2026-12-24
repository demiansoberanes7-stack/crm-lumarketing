/**
 * Texto que se puede dibujar con las fuentes WinAnsi de pdf-lib.
 *
 * Los negocios escriben características con emojis, guiones largos y comillas
 * curias. Las fuentes estándar del PDF solo cubren ASCII y Latin-1, así que un
 * solo emoji (por ejemplo 📅) hace fallar todo el endpoint. Se normaliza aquí,
 * antes de cualquier `drawText`, y se eliminan los code points que no caben.
 */
const REPLACEMENTS: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201C": '"',
  "\u201D": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2022": "-",
  "\u00B7": "-",
  "\u00A0": " ",
  "\u2122": "",
  "\u20AC": "EUR",
  "\u00A3": "GBP",
  "\u33A1": "m2",
};

export function safeFichaText(value: unknown): string {
  const text = typeof value === "string" ? value : value == null ? "" : JSON.stringify(value);
  let out = "";
  for (const char of text.normalize("NFC")) {
    // Un salto de línea separa palabras: descartarlo las imprimía pegadas.
    if (char === "\n" || char === "\r" || char === "\t") {
      out += " ";
      continue;
    }
    const replacement = REPLACEMENTS[char];
    if (replacement !== undefined) {
      out += replacement;
      continue;
    }
    const codePoint = char.codePointAt(0) ?? 0;
    if ((codePoint >= 0x20 && codePoint <= 0x7e) || (codePoint >= 0xa0 && codePoint <= 0xff)) {
      out += char;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}
