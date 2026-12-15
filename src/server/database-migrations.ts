import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { existsSync } from "node:fs";
import path from "node:path";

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
  try {
    await migrate(drizzle(client), { migrationsFolder });
    console.info(`[boot] migraciones aplicadas desde ${migrationsFolder}`);
  } catch (cause) {
    console.error("[boot] migraciones fallaron; Next no atenderá solicitudes con esquema incierto", cause);
    throw cause;
  } finally {
    await client.end({ timeout: 5 });
  }
}
