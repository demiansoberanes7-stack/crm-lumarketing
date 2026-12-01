import postgres from "postgres";
import { randomBytes, createHash, createHmac } from "node:crypto";

/** Crea una sesión de prueba SOLO en el entorno local para el E2E. */
const url = process.env.DATABASE_URL;
if (!url.includes("localhost") && !url.includes("127.0.0.1")) {
  throw new Error("Este script solo puede ejecutarse contra la BD local");
}
const sql = postgres(url, { max: 1 });
const email = process.env.CONNECT_EMAIL ?? "demo@lumark.mx";
const user = (await sql`select id from "user" where email = ${email} limit 1`)[0];
if (!user) throw new Error(`Usuario ${email} no encontrado`);
const token = randomBytes(32).toString("base64url");
const sessionId = randomBytes(16).toString("hex");
const expires = new Date(Date.now() + 30 * 60_000);
await sql`insert into "session" (id, user_id, token, expires_at, created_at, updated_at)
  values (${sessionId}, ${user.id}, ${token}, ${expires}, now(), now())
  on conflict (id) do nothing`;
const secret = process.env.BETTER_AUTH_SECRET;
const signature = createHmac("sha256", secret).update(token).digest("base64");
const signed = encodeURIComponent(`${token}.${signature}`);
console.log(`CONNECT_SESSION_COOKIE=better-auth.session_token=${signed}`);
console.log(`SESSION_ID=${sessionId}`);
await sql.end();
