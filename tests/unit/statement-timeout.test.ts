import { drizzle } from "drizzle-orm/pg-proxy";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ran: string[] = [];
let answer: (query: string) => unknown[] = () => [];

vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  const db = drizzle(async (query) => {
    ran.push(query.replace(/\s+/g, " "));
    return { rows: answer(query) };
  }, { schema });
  return {
    schema,
    // postgres.js entrega las filas directamente; pg-proxy, dentro de `rows`.
    getDb: () => new Proxy(db, {
      get: (target, key) => key === "execute"
        ? async (query: Parameters<typeof db.execute>[0]) => {
            const result = await target.execute(query) as unknown as unknown[] | { rows: unknown[] };
            return Array.isArray(result) ? result : result.rows;
          }
        : Reflect.get(target, key),
    }),
  };
});
vi.mock("@/server/read-schema", () => ({ ensureReadSchema: async () => undefined }));
vi.mock("@/server/ai/channel-policy", () => ({ disabledChannelsFor: async () => [] }));

const { applyStatementTimeout, statementTimeoutMs } = await import("@/server/statement-timeout");
const { listConversations } = await import("@/server/inbox/queries");

beforeEach(() => { ran.length = 0; answer = () => []; vi.spyOn(console, "info").mockImplementation(() => undefined); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("límite por consulta", () => {
  it("vale 15 s por defecto, se puede quitar y rechaza valores peligrosos", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(statementTimeoutMs(undefined)).toBe(15_000);
    expect(statementTimeoutMs("30000")).toBe(30_000);
    expect(statementTimeoutMs("0")).toBeNull();
    for (const bad of ["15", "15s", "-1", "9999999999"]) expect(statementTimeoutMs(bad)).toBe(15_000);
  });

  const current = (value: string | null) => {
    answer = (query) => query.includes("pg_db_role_setting") ? [{ role: "app", db: "crm", current: value }] : [];
  };

  it("solo cambia la base cuando el valor es distinto", async () => {
    current("statement_timeout=15000");
    await applyStatementTimeout();
    expect(ran).toHaveLength(1);
    ran.length = 0;
    current(null);
    await applyStatementTimeout();
    expect(ran.at(-1)).toBe('alter role "app" in database "crm" set statement_timeout = 15000');
  });

  it("al apagarlo retira el que había puesto", async () => {
    vi.stubEnv("DB_STATEMENT_TIMEOUT_MS", "0");
    current("statement_timeout=15000");
    await applyStatementTimeout();
    expect(ran.at(-1)).toBe('alter role "app" in database "crm" reset statement_timeout');
  });
});

describe("lista de la Bandeja", () => {
  it("cada subconsulta de mensajes filtra por negocio, para usar el índice", async () => {
    await listConversations("org_1");
    const query = ran.find((text) => text.includes("from message m")) ?? "";
    const parts = query.split("from message m").slice(1);
    expect(parts).toHaveLength(3);
    for (const part of parts) {
      expect(part.split("limit 1")[0]).toContain('m.organization_id = "conversation"."organization_id"');
    }
  });
});
