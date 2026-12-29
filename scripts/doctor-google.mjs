/**
 * Revisa la configuración de Google sin cambiar nada: `pnpm doctor:google`.
 * Nunca imprime claves. Con `--red` además pregunta a Google si cada permiso
 * sigue vivo (solo lo renueva en memoria; no guarda nada).
 */
import { createDecipheriv } from "node:crypto";
import postgres from "postgres";

const env = process.env;
const lines = [];
let bad = 0;
const say = (name, status, detail = "") => { lines.push(`${name}: ${status}${detail ? ` (${detail})` : ""}`); if (["ERROR", "NEEDS_REAUTH"].includes(status)) bad++; };
const open = (cipher, iv, tag) => {
  const key = Buffer.from(env.ENCRYPTION_KEY ?? "", "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(cipher, "base64")), decipher.final()]).toString();
};
const tryOpen = (text) => { try { return open(...text); } catch { return null; } };
const NEEDS = { analytics: ["https://www.googleapis.com/auth/analytics.readonly"], "search-console": ["https://www.googleapis.com/auth/webmasters.readonly"], ads: ["https://www.googleapis.com/auth/adwords"], "ads-ventas": ["https://www.googleapis.com/auth/adwords", "https://www.googleapis.com/auth/datamanager"], "ads-calificados": ["https://www.googleapis.com/auth/adwords", "https://www.googleapis.com/auth/datamanager"] };

const key = Buffer.from(env.ENCRYPTION_KEY ?? "", "base64");
say("ENCRYPTION", key.length === 32 ? "OK" : "ERROR", key.length === 32 ? "claves v1" : "ENCRYPTION_KEY debe ser 32 bytes en base64");
let base;
try { base = new URL(env.APP_BASE_URL ?? ""); } catch { /* se informa abajo */ }
if (!base) say("REDIRECT URI", "ERROR", "falta APP_BASE_URL");
else say("REDIRECT URI", base.protocol === "https:" || ["localhost", "127.0.0.1"].includes(base.hostname) ? "OK" : "ERROR", `${base.origin}/api/settings/google/oauth/callback`);

if (!env.DATABASE_URL) say("DATABASE", "ERROR", "falta DATABASE_URL");
else {
  const sql = postgres(env.DATABASE_URL, { max: 1, onnotice: () => undefined, connection: { default_transaction_read_only: true } });
  try {
    const [app] = await sql`select client_id, client_secret from google_app_config where id = 'default'`;
    const sealed = app?.client_secret?.startsWith("enc:v1:") ? app.client_secret.slice(7).split(".") : null;
    const secret = sealed && tryOpen(sealed);
    say("GOOGLE OAUTH", !app ? "NEEDS_CONFIGURATION" : secret ? "OK" : "ERROR", !app ? "registra la app en Ajustes → Google" : secret ? "" : "la clave guardada no abre con esta ENCRYPTION_KEY");
    const links = await sql`select l.service, l.organization_id, l.resource_id, c.id, c.status, c.scopes, c.last_error, c.refresh_token, c.client_id from google_service_link l join google_connection c on c.id = l.connection_id and c.organization_id = l.organization_id order by 1`;
    for (const [service, label] of [["analytics", "ANALYTICS"], ["search-console", "SEARCH CONSOLE"], ["ads", "GOOGLE ADS"], ["ads-ventas", "VENTAS A GOOGLE ADS"], ["ads-calificados", "CALIFICADOS A GOOGLE ADS"]]) {
      const rows = links.filter((row) => row.service === service);
      if (!rows.length) { say(label, "NOT_CONNECTED"); continue; }
      for (const row of rows) {
        const name = `${label} [${row.organization_id.slice(0, 10)}]`;
        const missing = NEEDS[service].filter((scope) => !row.scopes.split(/\s+/).includes(scope));
        const [, ...parts] = row.refresh_token.split(".");
        const refresh = (() => { try { const [org, id, token] = JSON.parse(tryOpen(parts)); return org === row.organization_id && id === row.id ? token : null; } catch { return null; } })();
        if (row.status !== "connected") say(name, "NEEDS_REAUTH", row.last_error ?? row.status);
        else if (!refresh) say(name, "ERROR", "la clave guardada no abre");
        else if (missing.length) say(name, "NEEDS_REAUTH", "falta un permiso");
        else if (!row.resource_id) say(name, "NEEDS_CONFIGURATION", "falta elegir qué ver");
        else if (row.client_id === "service_account") say(name, "OK", "archivo JSON");
        else if (process.argv.includes("--red") && secret) {
          const res = await fetch(`${(env.GOOGLE_OAUTH_BASE_URL ?? "https://oauth2.googleapis.com").replace(/\/+$/, "")}/token`, { method: "POST", signal: AbortSignal.timeout(15_000), body: new URLSearchParams({ client_id: app.client_id, client_secret: secret, refresh_token: refresh, grant_type: "refresh_token" }) }).catch(() => null);
          const error = res?.ok ? null : (await res?.json().catch(() => null))?.error;
          say(name, res?.ok ? "OK" : error === "invalid_grant" ? "NEEDS_REAUTH" : "ERROR", res?.ok ? "" : typeof error === "string" ? error : "sin respuesta de Google");
        } else say(name, "OK");
      }
    }
    const calendars = await sql`select status, count(*)::int as n from google_credentials group by 1`;
    const broken = calendars.find((row) => row.status !== "connected")?.n ?? 0;
    say("CALENDAR", !calendars.length ? "NOT_CONNECTED" : broken ? "NEEDS_REAUTH" : "OK", calendars.length ? `${calendars.reduce((sum, row) => sum + row.n, 0)} conectados${broken ? `, ${broken} por reconectar` : ""}` : "");
  } catch (error) { say("DATABASE", "ERROR", error?.code === "42P01" ? "faltan migraciones" : "no se pudo leer"); } finally { await sql.end(); }
}
console.log(lines.join("\n"));
process.exit(bad ? 1 : 0);
