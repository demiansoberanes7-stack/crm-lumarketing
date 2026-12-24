export const ALL_CREDITS = "Todos los créditos";
export const CASH = "Contado";
/** Los créditos que cubre «Todos los créditos». */
export const CREDIT_TYPES = ["Infonavit", "Fovissste", "Bancario"] as const;
export const FINANCING_OPTIONS: string[] = [ALL_CREDITS, ...CREDIT_TYPES, CASH];

const isCredit = (option: string) => (CREDIT_TYPES as readonly string[]).includes(option);

/** La ficha guarda los tipos en un solo texto: «Infonavit, Bancario». */
export function parseFinancing(value: string): string[] {
  const found = value.split(/[,;/\n]+/).map((item) => item.trim()).filter(Boolean)
    .map((item) => FINANCING_OPTIONS.find((option) => option.toLowerCase() === item.toLowerCase()) ?? item);
  return [...new Set(found)];
}

function formatFinancing(selected: string[]): string {
  const rank = (option: string) => {
    const index = FINANCING_OPTIONS.indexOf(option);
    return index < 0 ? FINANCING_OPTIONS.length : index;
  };
  return [...selected].sort((a, b) => rank(a) - rank(b)).join(", ");
}

/** «Todos los créditos» palomea también cada crédito, para que se vea qué incluye. */
export function isFinancingSelected(value: string, option: string): boolean {
  const selected = parseFinancing(value);
  return selected.includes(option) || (isCredit(option) && selected.includes(ALL_CREDITS));
}

export function toggleFinancing(value: string, option: string): string {
  const selected = parseFinancing(value);
  const all = selected.includes(ALL_CREDITS);
  const others = selected.filter((item) => item !== ALL_CREDITS && !isCredit(item));
  if (option === ALL_CREDITS) return formatFinancing(all ? others : [ALL_CREDITS, ...others]);
  if (!isCredit(option)) {
    return formatFinancing(selected.includes(option) ? selected.filter((item) => item !== option) : [...selected, option]);
  }
  const credits = all ? [...CREDIT_TYPES] : CREDIT_TYPES.filter((item) => selected.includes(item));
  const next = credits.includes(option as (typeof CREDIT_TYPES)[number])
    ? credits.filter((item) => item !== option)
    : [...credits, option];
  return formatFinancing([...(next.length === CREDIT_TYPES.length ? [ALL_CREDITS] : next), ...others]);
}

/** Texto del volante: «Acepta Infonavit, Bancario y pago de contado». */
export function financingLabel(value: string): string {
  const selected = parseFinancing(value);
  if (!selected.length) return "";
  const credits = selected.filter((item) => item !== CASH);
  if (!credits.length) return "Pago de contado";
  const parts = selected.includes(CASH) ? [...credits, "pago de contado"] : credits;
  return `Acepta ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}` : parts[0]}`;
}
