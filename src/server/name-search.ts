import { and, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { digitsOnly, normalizeForSearch } from "@/lib/search";

const UNACCENT_FROM = "áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ";
const UNACCENT_TO = "aaaaaeeeeiiiiooooouuuuncAAAAAEEEEIIIIOOOOOUUUUNC";

/** Columna sin acentos ni mayúsculas, sin depender de la extensión `unaccent`. */
export const unaccented = (column: AnyColumn): SQL =>
  sql`lower(translate(${column}, ${UNACCENT_FROM}, ${UNACCENT_TO}))`;

/**
 * Buscar a alguien mientras se teclea: todas las palabras en el nombre, en
 * cualquier orden, o el teléfono por dígitos. No mira notas ni dirección, que
 * en una lista de nombres solo meten ruido.
 */
export function nameOrPhoneSearch(names: AnyColumn[], phone: AnyColumn, q: string): SQL | undefined {
  const digits = digitsOnly(q);
  if (digits.length >= 3 && !/[a-z]/i.test(q)) {
    return sql`regexp_replace(coalesce(${phone}, ''), '\\D', '', 'g') like ${`%${digits}%`}`;
  }
  const terms = normalizeForSearch(q).split(" ").filter(Boolean);
  if (terms.length === 0) return undefined;
  const text = sql`concat_ws(' ', ${sql.join(names.map(unaccented), sql`, `)})`;
  return and(...terms.map((term) => sql`${text} like ${`%${term}%`}`));
}
