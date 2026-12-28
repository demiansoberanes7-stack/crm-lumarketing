import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getEnv } from "@/lib/env";
import * as schema from "./schema";

/**
 * Cliente de BD único por proceso. En dev, Next recarga módulos: se cachea en
 * globalThis para no agotar conexiones.
 */
const globalForDb = globalThis as unknown as {
  __zorroSql?: postgres.Sql;
};

/**
 * ¿Se pueden reutilizar sentencias preparadas con esta URL?
 *
 * Exigen que la conexión sea siempre la misma sesión de Postgres: vale con
 * conexión directa y con el pooler en modo sesión (5432), no con el modo
 * transacción de Supabase (6543 o `pgbouncer=true`). `DB_PREPARE=false` las
 * apaga sin tocar código.
 */
export function canReusePreparedStatements(databaseUrl: string): boolean {
  if (process.env.DB_PREPARE === "false") return false;
  try {
    const url = new URL(databaseUrl);
    return url.port !== "6543" && url.searchParams.get("pgbouncer") !== "true";
  } catch {
    return false;
  }
}

/**
 * Un viaje a la base por consulta en vez de dos.
 *
 * Drizzle manda todo por `sql.unsafe(…, { prepare: false })`, y así postgres.js
 * pregunta primero los tipos de los parámetros y ejecuta después: dos viajes
 * por consulta, siempre. Con la sentencia preparada, la segunda vez que una
 * conexión ve la misma consulta va directa a ejecutarla. Se aplica también al
 * cliente que cada transacción recibe.
 */
export function reusePreparedStatements(client: postgres.Sql): postgres.Sql {
  type Unsafe = (query: string, args?: unknown[], options?: Record<string, unknown>) => unknown;
  type Scope = (...args: unknown[]) => unknown;
  const patch = (target: unknown): void => {
    const sql = target as { unsafe: Unsafe; begin?: Scope; savepoint?: Scope };
    const unsafe = sql.unsafe;
    sql.unsafe = (query, args = [], options = {}) =>
      Array.isArray(args) && args.length > 0
        ? unsafe(query, args, { ...options, prepare: true })
        : unsafe(query, args, options);
    for (const name of ["begin", "savepoint"] as const) {
      const original = sql[name];
      if (!original) continue;
      sql[name] = (...args) => {
        const run = args.pop() as (scope: unknown) => unknown;
        return original(...args, (scope: unknown) => {
          patch(scope);
          return run(scope);
        });
      };
    }
  };
  patch(client);
  return client;
}

function createClient() {
  const env = getEnv();
  // El pooler de Supabase (modo sesión) corta en 15 clientes por proyecto y el
  // default de postgres.js es 10 por proceso, así que una pestaña con varios
  // paneles abiertos y los pollers en vuelo agotaban el cupo: la API devolvía
  // 500 con (EMAXCONNSESSION) sin que nada estuviera realmente roto. Con 5
  // quedan conexiones para una segunda instancia y para el operador.
  // Abrir una conexión cuesta varios viajes y se pierden las sentencias ya
  // preparadas: con 20 s de espera, casi cada pantalla pagaba ese arranque.
  const client = postgres(env.DATABASE_URL, {
    max: 5,
    idle_timeout: 600,
    connect_timeout: 10,
    // Los importes son bigint y postgres.js los entrega como texto en las
    // consultas `sql` crudas: "100" + 1 daría "1001". En centavos caben de sobra
    // en un número de JS.
    types: { int8: { to: 20, from: [20], serialize: String, parse: Number } },
  });
  return canReusePreparedStatements(env.DATABASE_URL) ? reusePreparedStatements(client) : client;
}

export function getSql() {
  if (!globalForDb.__zorroSql) globalForDb.__zorroSql = createClient();
  return globalForDb.__zorroSql;
}

let cachedDb: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function getDb() {
  if (!cachedDb) cachedDb = drizzle(getSql(), { schema });
  return cachedDb;
}

export { schema };
