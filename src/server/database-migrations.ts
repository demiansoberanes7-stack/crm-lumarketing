import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Candado de migraciones, el mismo número que en `scripts/migrate.mjs`. Dos
 * arranques a la vez (una publicación encima de otra) leían «falta la 0164» y
 * la aplicaban dos veces.
 */
export const MIGRATION_LOCK_KEY = 7_401_640_163;

/** Apply the checked-in migration journal before this Next worker accepts traffic. */
export async function applyDatabaseMigrations(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL no está definida; no se puede arrancar sin comprobar el esquema.");

  const candidates = [
    process.env.MIGRATIONS_DIR,
    path.resolve(process.cwd(), "drizzle"),
    path.resolve(process.cwd(), "../drizzle"),
    path.resolve(process.cwd(), "../../drizzle"),
  ].filter((candidate): candidate is string => Boolean(candidate));
  const migrationsFolder = candidates.find((candidate) =>
    existsSync(path.join(candidate, "meta", "_journal.json"))
  );
  if (!migrationsFolder) {
    throw new Error(`No se encontró el journal de Drizzle en el worker Next. Rutas inspeccionadas: ${candidates.join(", ")}`);
  }

  const client = postgres(databaseUrl, { max: 1, connect_timeout: 15, idle_timeout: 5 });
  // El candado va en su propia conexión y dura lo que su transacción: uno de
  // sesión se quedaría tomado para siempre detrás de un pooler de transacciones.
  const lock = postgres(databaseUrl, { max: 1, connect_timeout: 15 });
  try {
    await lock.begin(async (tx) => {
      // El límite por consulta es para las pantallas: ni esperar el candado ni una
      // migración larga deben cortarse a la mitad.
      await tx`set local statement_timeout = 0`;
      await tx`set local lock_timeout = '5min'`;
      await tx`select pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`;
      await client`set statement_timeout = 0`;
      await migrate(drizzle(client), { migrationsFolder });
      // El pooler puede reutilizar esta sesión para una pantalla.
      await client`reset statement_timeout`;
    });
    console.info(`[boot] migraciones aplicadas desde ${migrationsFolder}`);
  } catch (cause) {
    console.error("[boot] migraciones fallaron; Next no atenderá solicitudes con esquema incierto", cause);
    throw cause;
  } finally {
    await Promise.all([client.end({ timeout: 5 }), lock.end({ timeout: 5 })]);
  }
}
