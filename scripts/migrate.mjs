/**
 * Migraciones antes de servir Next en Docker y en el start de Node administrado.
 * No correr en el build/pre-deploy: puede ejecutarse con una versión anterior
 * y fallar antes de que el despliegue nuevo quede activo.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Mismo número que `MIGRATION_LOCK_KEY` en src/server/database-migrations.ts.
const MIGRATION_LOCK_KEY = 7_401_640_163;

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[migrate] DATABASE_URL no está definida");
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationCandidates = [
  process.env.MIGRATIONS_DIR,
  path.resolve(process.cwd(), "drizzle"),
  path.resolve(here, "drizzle"),
  path.resolve(here, "../drizzle"),
].filter(Boolean);
const migrationsFolder = migrationCandidates.find((candidate) =>
  existsSync(path.join(candidate, "meta", "_journal.json"))
);
if (!migrationsFolder) {
  console.error("[migrate] No se encontró drizzle/meta/_journal.json junto a la aplicación");
  process.exit(1);
}

function readMigrationManifest() {
  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));
  let previousWhen = -1;
  const hashes = new Set();

  return journal.entries.map((entry) => {
    if (!Number.isSafeInteger(entry.when) || entry.when <= previousWhen) {
      throw new Error(`Orden de migraciones inválido en ${entry.tag}`);
    }
    previousWhen = entry.when;

    const contents = readFileSync(path.join(migrationsFolder, `${entry.tag}.sql`));
    const hash = createHash("sha256").update(contents).digest("hex");
    if (hashes.has(hash)) throw new Error(`Hash duplicado en ${entry.tag}`);
    hashes.add(hash);
    return { tag: entry.tag, hash, when: entry.when };
  });
}

async function reconcileMigrationLedger(sql, manifest) {
  const [table] = await sql`select to_regclass('drizzle.__drizzle_migrations') as name`;
  if (!table?.name) return;

  const byHash = new Map(manifest.map((migration) => [migration.hash, migration]));
  let corrected = 0;
  let purged = 0;
  let newer = 0;
  const lastWhen = BigInt(manifest.at(-1)?.when ?? 0);

  await sql.begin(async (tx) => {
    await tx`lock table drizzle.__drizzle_migrations in exclusive mode`;
    const rows = await tx`
      select id, hash, created_at
      from drizzle.__drizzle_migrations
      order by id
    `;
    const seen = new Set();
    // Al regresar a una versión anterior, la base ya tiene migraciones que este
    // código no conoce. Borrarlas del registro haría que la versión nueva las
    // repitiera al volver, y no arrancara si alguna no admite repetirse. Solo se
    // conservan si aquí no falta ninguna por aplicar; si falta, son restos que
    // taparían la pendiente.
    const applied = new Set(rows.map((row) => row.hash));
    const upToDate = manifest.every((migration) => applied.has(migration.hash));

    for (const row of rows) {
      const migration = byHash.get(row.hash);
      if (!migration) {
        if (upToDate && BigInt(row.created_at) > lastWhen) {
          newer++;
          continue;
        }
        await tx`delete from drizzle.__drizzle_migrations where id = ${row.id}`;
        purged++;
        continue;
      }
      if (seen.has(row.hash)) {
        throw new Error(`Hash duplicado en el ledger de migraciones (${migration.tag})`);
      }
      seen.add(row.hash);

      if (BigInt(row.created_at) !== BigInt(migration.when)) {
        await tx`
          update drizzle.__drizzle_migrations
          set created_at = ${migration.when}
          where id = ${row.id}
        `;
        corrected++;
      }
    }
  });

  if (newer) {
    console.warn(`[migrate] la base tiene ${newer} migración(es) de una versión más nueva; se conservan`);
  }
  if (corrected || purged) {
    console.log(
      `[migrate] ledger reconciliado por hash: ${corrected} watermark(s) corregido(s), ${purged} fila(s) huérfana(s) eliminada(s)`
    );
  }
}

const manifest = readMigrationManifest();
const maxAttempts = 15;
for (let attempt = 1; attempt <= maxAttempts; attempt++) {
  const sql = postgres(url, { max: 1 });
  // En su propia conexión y atado a la transacción: ver database-migrations.ts.
  const lock = postgres(url, { max: 1 });
  try {
    await lock.begin(async (tx) => {
      // El límite por consulta es para las pantallas: ni esperar el candado ni una
      // migración larga deben cortarse a la mitad.
      await tx`set local statement_timeout = 0`;
      await tx`set local lock_timeout = '5min'`;
      await tx`select pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`;
      await sql`set statement_timeout = 0`;
      await reconcileMigrationLedger(sql, manifest);
      await migrate(drizzle(sql), { migrationsFolder });
      // El pooler puede reutilizar esta sesión para una pantalla.
      await sql`reset statement_timeout`;
    });
    console.log("[migrate] migraciones aplicadas");
    await Promise.all([sql.end(), lock.end()]);
    process.exit(0);
  } catch (err) {
    await Promise.all([sql.end(), lock.end()]).catch(() => {});
    if (attempt === maxAttempts) {
      console.error("[migrate] falló tras varios intentos:", err);
      process.exit(1);
    }
    console.log(
      `[migrate] BD no lista (intento ${attempt}/${maxAttempts}), reintento en 2s…`
    );
    await new Promise((r) => setTimeout(r, 2000));
  }
}
