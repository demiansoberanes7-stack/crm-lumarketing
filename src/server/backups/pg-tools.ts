import { spawn, spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { getEnv } from "@/lib/env";

export type ParsedDatabaseUrl = {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
  sslmode: string;
};

/** Parsea DATABASE_URL sin exponer credenciales en argv ni en logs. */
export function parseDatabaseUrl(url: string): ParsedDatabaseUrl | null {
  try {
    const parsed = new URL(url);
    if (!["postgres:", "postgresql:"].includes(parsed.protocol)) return null;
    const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
    if (!parsed.hostname || !parsed.username || !database) return null;
    return {
      host: parsed.hostname,
      port: parsed.port || "5432",
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database,
      sslmode: parsed.searchParams.get("sslmode") ?? "prefer",
    };
  } catch {
    return null;
  }
}

function pgEnv(url: string): NodeJS.ProcessEnv {
  const parsed = parseDatabaseUrl(url);
  if (!parsed) throw new Error("URL de PostgreSQL inválida.");
  // El pooler de Supabase en 6543 es de transacción y no conserva la sesión que
  // pg_dump/pg_restore necesitan; el mismo host atiende el modo sesión en 5432.
  const port = parsed.host.endsWith(".pooler.supabase.com") && parsed.port === "6543" ? "5432" : parsed.port;
  return {
    ...process.env,
    PGHOST: parsed.host,
    PGPORT: port,
    PGUSER: parsed.user,
    PGPASSWORD: parsed.password,
    PGDATABASE: parsed.database,
    PGSSLMODE: parsed.sslmode,
    PGAPPNAME: "crm-saas-backup",
  };
}

/** El proyecto de Supabase, que viaja en el host directo o en el usuario del pooler. */
function supabaseProject(db: ParsedDatabaseUrl): string | null {
  return /^db\.([a-z0-9]+)\.supabase\.co$/.exec(db.host)?.[1]
    ?? (db.host.endsWith(".pooler.supabase.com") ? db.user.split(".")[1] ?? null : null);
}

/**
 * ¿Esta URL apunta a la base de producción? Restaurar encima la borraría, así que
 * ante la duda responde que sí. No basta comparar la URL: la misma base de
 * Supabase tiene dirección directa y dos puertos de pooler, y todos los proyectos
 * de una región comparten el host del pooler.
 */
export function isProductionDatabase(url: string): boolean {
  const production = parseDatabaseUrl(getEnv().DATABASE_URL);
  const candidate = parseDatabaseUrl(url);
  if (!production || !candidate) return true;
  const projects = [supabaseProject(production), supabaseProject(candidate)];
  if (projects[0] && projects[1]) return projects[0] === projects[1];
  return production.host === candidate.host && production.port === candidate.port && production.database === candidate.database;
}

/** Prueba de conexión de solo lectura al staging (SELECT 1), sin tocar datos. */
export async function verifyStagingDatabase(stagingDatabaseUrl: string): Promise<boolean> {
  const parsed = parseDatabaseUrl(stagingDatabaseUrl);
  if (!parsed) return false;
  const postgres = (await import("postgres")).default;
  const client = postgres(stagingDatabaseUrl, {
    max: 1,
    connect_timeout: 10,
    idle_timeout: 2,
    ssl: parsed.sslmode === "require" || parsed.sslmode === "verify-ca" || parsed.sslmode === "verify-full" ? "require" : false,
  });
  try {
    const rows = await client`SELECT 1 AS ok`;
    return rows[0]?.ok === 1;
  } catch {
    return false;
  } finally {
    await client.end({ timeout: 3 }).catch(() => undefined);
  }
}

/** Comprueba si el runtime tiene las herramientas oficiales de PostgreSQL. */
export function pgToolsAvailable(): { pgDump: boolean; pgRestore: boolean } {
  const dump = spawnSync("pg_dump", ["--version"], { stdio: "ignore", timeout: 5000 });
  const restore = spawnSync("pg_restore", ["--version"], { stdio: "ignore", timeout: 5000 });
  return { pgDump: dump.status === 0, pgRestore: restore.status === 0 };
}

function key(): Buffer {
  const value = Buffer.from(getEnv().ENCRYPTION_KEY, "base64");
  if (value.length !== 32) throw new Error("ENCRYPTION_KEY inválida para respaldos.");
  return value;
}

export type EncryptedArtifact = {
  ciphertextPath: string;
  iv: string;
  tag: string;
  plaintextSha256: string;
  plaintextBytes: number;
  ciphertextSha256: string;
  ciphertextBytes: number;
};

/** pg_dump (custom) → AES-256-GCM en disco, sin bufferizar el volumen en memoria. */
export async function createEncryptedDump(databaseUrl: string, destinationPath: string): Promise<EncryptedArtifact> {
  // Solo los esquemas del CRM. Los que administra el hosting (auth, storage,
  // vault… en Supabase) no guardan datos nuestros y harían fallar la restauración.
  const args = ["--format=custom", "--no-owner", "--no-acl", "--compress=9", "--schema=public", "--schema=drizzle"];
  const child = spawn("pg_dump", args, {
    shell: false,
    env: pgEnv(databaseUrl),
    stdio: ["ignore", "pipe", "pipe"],
  });

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const plainHash = createHash("sha256");
  const cipherHash = createHash("sha256");
  let plaintextBytes = 0;
  let ciphertextBytes = 0;
  let stderr = "";

  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
    if (stderr.length > 4000) stderr = stderr.slice(-4000);
  });

  const out = createWriteStream(destinationPath);
  // Formato autocontenido: IV (12 bytes) al inicio, tag GCM (16 bytes) al final.
  // Así el archivo subido a Drive se puede restaurar sin metadatos sueltos y su
  // SHA-256 cubre también la cabecera y el tag.
  let tag: Buffer = Buffer.alloc(0);
  const collect = (async () => {
    out.write(iv);
    ciphertextBytes += iv.length;
    cipherHash.update(iv);
    for await (const chunk of child.stdout) {
      const buffer = chunk as Buffer;
      plaintextBytes += buffer.length;
      plainHash.update(buffer);
      const encrypted = cipher.update(buffer);
      if (encrypted.length) {
        ciphertextBytes += encrypted.length;
        cipherHash.update(encrypted);
        if (!out.write(encrypted)) {
          await new Promise<void>((resolve) => out.once("drain", resolve));
        }
      }
    }
    const tail = cipher.final();
    if (tail.length) {
      ciphertextBytes += tail.length;
      cipherHash.update(tail);
      if (!out.write(tail)) await new Promise<void>((resolve) => out.once("drain", resolve));
    }
    tag = cipher.getAuthTag();
    ciphertextBytes += tag.length;
    cipherHash.update(tag);
    out.write(tag);
    out.end();
    await new Promise<void>((resolve, reject) => {
      out.on("finish", resolve);
      out.on("error", reject);
    });
  })();

  const [exitCode] = await Promise.all([
    new Promise<number | null>((resolve) => child.on("close", resolve)),
    collect,
  ]);
  if (exitCode !== 0 || plaintextBytes === 0) {
    throw new Error(`pg_dump falló (código ${exitCode}): ${stderr.slice(0, 300)}`);
  }
  return {
    ciphertextPath: destinationPath,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    plaintextSha256: plainHash.digest("hex"),
    plaintextBytes,
    ciphertextSha256: cipherHash.digest("hex"),
    ciphertextBytes,
  };
}

/** Descifra y restaura un dump en PostgreSQL de staging, nunca en producción. */
export async function restoreEncryptedDump(input: {
  ciphertextPath: string;
  expectedSha256: string;
  stagingDatabaseUrl: string;
}): Promise<void> {
  const staging = parseDatabaseUrl(input.stagingDatabaseUrl);
  if (!staging) throw new Error("URL de base de datos inválida.");
  if (isProductionDatabase(input.stagingDatabaseUrl)) {
    throw new Error("La restauración de prueba está bloqueada: el destino coincide con producción.");
  }

  const { createReadStream } = await import("node:fs");
  const { open, rm, stat } = await import("node:fs/promises");
  const size = (await stat(input.ciphertextPath)).size;
  if (size < 64) throw new Error("El archivo de respaldo no tiene cabecera válida.");
  const handle = await open(input.ciphertextPath, "r");
  let iv: Buffer;
  let tag: Buffer;
  try {
    const head = Buffer.alloc(12);
    const tailBuf = Buffer.alloc(16);
    const readHead = await handle.read(head, 0, 12, 0);
    const readTail = await handle.read(tailBuf, 0, 16, size - 16);
    if (readHead.bytesRead !== 12 || readTail.bytesRead !== 16) {
      throw new Error("El archivo de respaldo no tiene cabecera válida.");
    }
    iv = head;
    tag = tailBuf;
  } finally {
    await handle.close();
  }

  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  const plainHash = createHash("sha256");
  const hashStream = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      plainHash.update(chunk);
      callback(null, chunk);
    },
  });
  const restorePath = `${input.ciphertextPath}.restore`;
  await pipeline(
    createReadStream(input.ciphertextPath, { start: 12, end: size - 17 }),
    decipher,
    hashStream,
    createWriteStream(restorePath)
  );
  const digest = plainHash.digest("hex");
  if (digest !== input.expectedSha256) {
    await rm(restorePath, { force: true }).catch(() => undefined);
    throw new Error("El respaldo no pasó la verificación de integridad (SHA-256).");
  }

  const child = spawn(
    "pg_restore",
    ["--clean", "--if-exists", "--no-owner", "--no-acl", "--dbname", staging.database, restorePath],
    { shell: false, env: pgEnv(input.stagingDatabaseUrl), stdio: ["ignore", "ignore", "pipe"] }
  );
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
    if (stderr.length > 4000) stderr = stderr.slice(-4000);
  });
  const exitCode = await new Promise<number | null>((resolve) => child.on("close", resolve));
  if (exitCode !== 0) {
    throw new Error(`pg_restore falló (código ${exitCode}): ${stderr.slice(0, 300)}`);
  }
}
