import { sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";

const DEFAULT_MS = 15_000;
const state = globalThis as typeof globalThis & { __statementLimit?: number | null };
/** Menos de un segundo cortaría consultas normales; más de diez minutos no limita nada. */
const MIN_MS = 1_000;
const MAX_MS = 600_000;

/** `null` = sin límite propio: manda el de la base. */
export function statementTimeoutMs(raw = process.env.DB_STATEMENT_TIMEOUT_MS): number | null {
  const value = raw?.trim();
  if (!value) return DEFAULT_MS;
  if (value === "0" || value === "off") return null;
  const ms = Number(value);
  if (!Number.isInteger(ms) || ms < MIN_MS || ms > MAX_MS) {
    console.warn(`[boot] DB_STATEMENT_TIMEOUT_MS inválido; se usa ${DEFAULT_MS}`);
    return DEFAULT_MS;
  }
  return ms;
}

/**
 * Corta en la base las consultas que ya nadie espera. Sin esto, una lenta retiene
 * una de las 5 conexiones del CRM aunque se cierre la pantalla, y unas pocas
 * detienen todo lo demás.
 *
 * Va en el rol, y no en la conexión, porque el pooler de Supabase no reenvía los
 * parámetros de arranque y un `SET` por consulta costaría un viaje más. Solo
 * afecta a este usuario en esta base y a las conexiones que se abran después.
 */
export async function applyStatementTimeout(): Promise<void> {
  const ms = statementTimeoutMs();
  const wanted = ms === null ? null : `statement_timeout=${ms}`;
  const db = getDb();
  const [row] = await db.execute<{ role: string; db: string; current: string | null }>(sql`
    select current_user as role, current_database() as db, (
      select setting from pg_db_role_setting s, unnest(s.setconfig) as setting
      where s.setrole = (select oid from pg_roles where rolname = current_user)
        and s.setdatabase = (select oid from pg_database where datname = current_database())
        and setting like 'statement_timeout=%'
    ) as current`);
  if (!row) return;
  if (row.current === wanted) { state.__statementLimit = ms; return; }
  const target = sql`alter role ${sql.identifier(row.role)} in database ${sql.identifier(row.db)}`;
  await db.execute(ms === null
    ? sql`${target} reset statement_timeout`
    : sql`${target} set statement_timeout = ${sql.raw(String(ms))}`);
  // Las conexiones abiertas antes del cambio siguen sin límite: vale desde el siguiente arranque.
  console.info(`[boot] límite por consulta: ${ms === null ? "el de la base" : `${ms} ms`}`);
}

/**
 * Una consulta pesada con tope de 15 s. Si el usuario de la base ya lo trae
 * puesto (lo normal desde el segundo arranque), va directa: envolverla en una
 * transacción costaba cuatro viajes más a la base y era la mitad de la espera.
 */
export async function limitedQuery<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
  const limit = state.__statementLimit;
  if (typeof limit === "number" && limit <= DEFAULT_MS) return [...await getDb().execute(query)] as T[];
  return getDb().transaction(async (tx) => {
    // Juntas viajan en una sola vuelta; se ejecutan en este orden.
    const [, rows] = await Promise.all([tx.execute(sql`set local statement_timeout = '15s'`), tx.execute(query)]);
    return [...rows] as T[];
  });
}

/**
 * Los borrados masivos guardan antes su copia en la misma transacción: si se
 * cortan no se pierde nada, pero con muchos registros nunca terminarían.
 */
export async function allowLongStatements(tx: Pick<ReturnType<typeof getDb>, "execute">): Promise<void> {
  await tx.execute(sql`set local statement_timeout = '2min'`);
}
