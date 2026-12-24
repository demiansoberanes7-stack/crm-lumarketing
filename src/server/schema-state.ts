import { is, sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { getDb, schema } from "@/lib/db";

/**
 * ¿La base ya tiene todo lo que el código espera?
 *
 * Los `ensure*Schema` son una red para despliegues a medio migrar: repiten
 * decenas de `ALTER TABLE … IF NOT EXISTS`. Con la base al día no cambian nada,
 * pero cada sentencia cuesta un viaje a la BD, toma un bloqueo exclusivo de la
 * tabla y, en Supabase, obliga a recargar el caché del API. Al arrancar se
 * comprueba una sola vez, con una consulta de lectura; si no falta nada, esos
 * respaldos no se ejecutan. Si falta algo (o la comprobación falla) siguen
 * actuando exactamente como antes.
 */
const state = globalThis as typeof globalThis & { __schemaComplete?: boolean };

export function schemaIsComplete(): boolean {
  return state.__schemaComplete === true;
}

/** Solo para tests. */
export function setSchemaCompleteForTest(value: boolean): void {
  state.__schemaComplete = value;
}

/** Columnas (`tabla.columna`) e índices únicos que el código da por hechos. */
export function expectedSchema(): { columns: string[]; uniqueIndexes: string[] } {
  const columns: string[] = [];
  const uniqueIndexes: string[] = [];
  for (const value of Object.values(schema)) {
    if (!is(value, PgTable)) continue;
    const table = getTableConfig(value);
    for (const column of table.columns) columns.push(`${table.name}.${column.name}`);
    for (const index of table.indexes) {
      if (index.config.unique && index.config.name) uniqueIndexes.push(index.config.name);
    }
  }
  return { columns, uniqueIndexes };
}

/** Devuelve lo que falta; vacío = completo. Jamás escribe en la base. */
export async function verifySchema(): Promise<string[]> {
  const expected = expectedSchema();
  const rows = (await getDb().execute(sql`
    SELECT table_name || '.' || column_name AS name
      FROM information_schema.columns WHERE table_schema = current_schema()
    UNION ALL
    SELECT 'index:' || indexname FROM pg_indexes WHERE schemaname = current_schema()
  `)) as unknown as { name: string }[];
  const present = new Set(rows.map((row) => row.name));
  const missing = [
    ...expected.columns.filter((name) => !present.has(name)),
    ...expected.uniqueIndexes.filter((name) => !present.has(`index:${name}`)),
  ];
  state.__schemaComplete = missing.length === 0;
  if (missing.length > 0) {
    console.warn(`[boot] esquema incompleto (${missing.length}); siguen activos los respaldos:`, missing.slice(0, 20));
  }
  return missing;
}
