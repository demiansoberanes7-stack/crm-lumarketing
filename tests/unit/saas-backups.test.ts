import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backupActionSchema } from "@/lib/admin-backups";
import {
  backupConsentUrl,
  DRIVE_FILE_SCOPE,
  exchangeBackupAuthCode,
  getGoogleAccessToken,
  GoogleReconnectError,
} from "@/server/backups/google-auth";
import { openBackupOAuthState, readBackupOAuthState } from "@/server/backups/oauth-state";
import { isProductionDatabase, parseDatabaseUrl } from "@/server/backups/pg-tools";

const env = vi.hoisted(() => ({
  APP_BASE_URL: "https://crm.test/",
  DATABASE_URL: "postgres://postgres.abcprod:x@aws-0-us-east-1.pooler.supabase.com:6543/postgres",
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  GOOGLE_ACCOUNTS_BASE_URL: "https://accounts.google.com",
  GOOGLE_OAUTH_BASE_URL: "https://oauth2.googleapis.com",
}));
vi.mock("@/lib/env", async (original) => ({ ...(await original<typeof import("@/lib/env")>()), getEnv: () => env }));

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");
const client = { clientId: "123.apps.googleusercontent.com", clientSecret: "secreto-del-cliente" };

describe("respaldos SaaS cifrados y verificables", () => {
  it("valida cada acción y exige confirmación explícita para restaurar", () => {
    const ok = (action: unknown) => backupActionSchema.safeParse(action).success;
    expect(ok({ action: "start_oauth", ...client })).toBe(true);
    expect(ok({ action: "start_oauth", ...client, clientId: "no-es-un-cliente" })).toBe(false);
    expect(ok({ action: "save_settings", retentionDays: 30, enabled: true })).toBe(true);
    expect(ok({ action: "save_settings", retentionDays: 1, enabled: true })).toBe(false);
    expect(ok({ action: "save_settings", retentionDays: 30, enabled: true, sql: "DROP TABLE contact" })).toBe(false);
    expect(ok({ action: "test_restore", runId: "sbr_1", confirmation: "RESTAURAR_STAGING" })).toBe(true);
    expect(ok({ action: "test_restore", runId: "sbr_1", confirmation: "sí" })).toBe(false);
  });

  it("reconoce producción aunque la URL de Supabase cambie de forma", () => {
    expect(parseDatabaseUrl("https://example.com")).toBeNull();
    // Dirección directa y pooler de sesión del mismo proyecto.
    expect(isProductionDatabase("postgres://postgres:x@db.abcprod.supabase.co:5432/postgres")).toBe(true);
    expect(isProductionDatabase("postgres://postgres.abcprod:x@aws-0-us-east-1.pooler.supabase.com:5432/postgres")).toBe(true);
    // Otro proyecto detrás del mismo host de pooler sí es una base distinta.
    expect(isProductionDatabase("postgres://postgres.pruebas:x@aws-0-us-east-1.pooler.supabase.com:6543/postgres")).toBe(false);
    expect(isProductionDatabase("ilegible")).toBe(true);
  });

  it("bloquea limpieza sin respaldo verificado", () => {
    const cleanup = read("src", "app", "api", "admin", "data-cleanup", "route.ts");
    expect(cleanup).toContain("requireVerifiedBackupBeforeCleanup()");
    expect(cleanup).toContain("verified_backup_required");
  });
});

describe("conexión con la cuenta de Google", () => {
  const fetchMock = vi.fn();
  const google = (body: object, status = 200) => fetchMock.mockResolvedValueOnce(Response.json(body, { status }));
  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    fetchMock.mockReset();
  });

  it("pide solo el permiso que se limita a los archivos del CRM", () => {
    const url = new URL(backupConsentUrl({ clientId: client.clientId, state: "s1" }));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      scope: DRIVE_FILE_SCOPE,
      redirect_uri: "https://crm.test/api/admin/backups/oauth/callback",
      access_type: "offline",
      prompt: "consent",
    });
  });

  it("ata la vuelta a quien la inició, con vencimiento y sin exponer el secreto", () => {
    vi.useFakeTimers();
    const { state, setCookie } = openBackupOAuthState("usr_1", client);
    const value = decodeURIComponent(/=([^;]+)/.exec(setCookie)![1]!);
    expect(setCookie).toContain("HttpOnly");
    expect(value).not.toContain(client.clientSecret);
    expect(readBackupOAuthState(value, "usr_1", state)).toEqual(client);
    expect(readBackupOAuthState(value, "usr_2", state)).toBeNull();
    expect(readBackupOAuthState(value, "usr_1", "otro")).toBeNull();
    expect(readBackupOAuthState('{"state":"otro"}', "usr_1", "otro")).toBeNull();
    vi.advanceTimersByTime(11 * 60_000);
    expect(readBackupOAuthState(value, "usr_1", state)).toBeNull();
  });

  it("no acepta una autorización incompleta", async () => {
    google({ access_token: "a", refresh_token: "r", scope: "openid" });
    await expect(exchangeBackupAuthCode(client, "c")).rejects.toThrow("Falta el permiso de Drive");
    google({ access_token: "a", scope: DRIVE_FILE_SCOPE });
    await expect(exchangeBackupAuthCode(client, "c")).rejects.toThrow("permiso permanente");
    google({ access_token: "a", refresh_token: "r", scope: DRIVE_FILE_SCOPE });
    await expect(exchangeBackupAuthCode(client, "c")).resolves.toEqual({ ...client, refreshToken: "r" });
  });

  it("distingue un permiso retirado de una caída de Google", async () => {
    google({ error: "invalid_grant" }, 400);
    await expect(getGoogleAccessToken({ ...client, refreshToken: "r1" })).rejects.toBeInstanceOf(GoogleReconnectError);
    google({}, 503);
    await expect(getGoogleAccessToken({ ...client, refreshToken: "r1" })).rejects.not.toBeInstanceOf(GoogleReconnectError);
  });
});
