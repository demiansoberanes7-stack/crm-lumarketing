const HALF_KEYS = new Set(["medios banos", "medio bano", "medio banos"]);
const FULL_KEYS = new Set(["banos", "bano"]);

function normalizeKey(value: string): string {
  return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-MX");
}

/** 2 baños y 1 medio baño se capturan y se anuncian como 2.5. */
export function combineBathrooms(full: string, half: string): string {
  if (!(Number(half) > 0)) return full;
  if (!full.trim() || Number(full) === 0) return "0.5";
  return /^\d+$/.test(full.trim()) ? `${full.trim()}.5` : full;
}

/** Deja escribir 1.5 o 1,5 y descarta lo que no sea un número. */
export function bathroomsInput(value: string): string {
  const [whole = "", ...decimals] = value.replace(/,/g, ".").replace(/[^\d.]/g, "").split(".");
  return decimals.length ? `${whole || "0"}.${decimals.join("")}` : whole;
}

/**
 * Antes había un campo «Medios baños» aparte. Las fichas que aún lo traen se
 * leen con el total en «Baños»; al volver a guardarlas, el campo viejo desaparece.
 */
export function withCombinedBathrooms<T extends Record<string, string> | null | undefined>(characteristics: T): T {
  if (!characteristics) return characteristics;
  const entries = Object.entries(characteristics);
  const half = entries.find(([key]) => HALF_KEYS.has(normalizeKey(key)));
  if (!half) return characteristics;
  const full = entries.find(([key]) => FULL_KEYS.has(normalizeKey(key)));
  const total = combineBathrooms(String(full?.[1] ?? ""), String(half[1] ?? ""));
  const merged = entries.flatMap(([key, value]): Array<[string, string]> => {
    if (HALF_KEYS.has(normalizeKey(key))) return !full && total ? [["Baños", total]] : [];
    return [[key, key === full?.[0] ? total : value]];
  });
  return Object.fromEntries(merged) as T;
}
