/**
 * Formato numérico anglosajón (1,200,000.00) para lo que se captura a mano.
 *
 * Todo se hace sobre el texto, sin pasar por `Number`: así «1200.» conserva el
 * punto recién escrito y un importe largo no pierde dígitos.
 */
export type NumberFormatOptions = {
  /** Máximo de decimales; 0 = solo enteros. */
  decimals?: number;
  negative?: boolean;
  /** Completa los decimales («1,200» → «1,200.00»). */
  pad?: boolean;
};

const EUROPEAN = /^-?\d{1,3}(\.\d{3})+,\d{1,2}$/;

/** «$1,200,000.50» → «1200000.50»: lo que se guarda o se convierte con `Number`. */
export function toPlainNumber(raw: string, { decimals = 2, negative = false }: NumberFormatOptions = {}): string {
  let text = raw.replace(/[^\d.,-]/g, "");
  if (EUROPEAN.test(text)) text = text.replace(/\./g, "").replace(",", ".");
  const sign = negative && text.startsWith("-") ? "-" : "";
  text = text.replace(/[,-]/g, "");
  if (!text) return sign;
  const dot = text.indexOf(".");
  const whole = (dot < 0 ? text : text.slice(0, dot)).replace(/^0+(?=\d)/, "") || "0";
  if (dot < 0 || decimals === 0) return sign + whole;
  return `${sign}${whole}.${text.slice(dot + 1).replace(/\./g, "").slice(0, decimals)}`;
}

export function formatNumberText(raw: string, options: NumberFormatOptions = {}): string {
  const plain = toPlainNumber(raw, options);
  const [whole = "", fraction] = plain.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const decimals = options.decimals ?? 2;
  if (options.pad && decimals > 0 && /\d/.test(whole)) return `${grouped}.${(fraction ?? "").padEnd(decimals, "0")}`;
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/** Falso para textos como «180 m2» o «15% del total», que no deben tocarse. */
export function isNumericText(raw: string): boolean {
  return /^[\s$]*-?[\d.,\s]*$/.test(raw);
}

/** Posición del cursor tras formatear: detrás de los mismos dígitos que antes. */
export function caretAfterFormat(raw: string, caret: number, formatted: string, options: NumberFormatOptions = {}): number {
  const before = toPlainNumber(raw.slice(0, caret), options).length;
  let position = 0;
  for (let seen = 0; position < formatted.length && seen < before; position++) {
    if (formatted[position] !== ",") seen++;
  }
  return position;
}
