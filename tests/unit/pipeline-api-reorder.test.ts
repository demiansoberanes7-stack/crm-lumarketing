import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  recordDiagnostic: vi.fn(),
  getDb: vi.fn(),
  getVisiblePipeline: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: mocks.recordDiagnostic }));
vi.mock("@/server/pipelines", () => ({ getVisiblePipeline: mocks.getVisiblePipeline }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));

import { POST } from "@/app/api/pipeline/stages/reorder/route";

const state = {
  rows: [] as { id: string; position: number; pipeline: string }[],
  filtered: null as { id: string; position: number; pipeline: string }[] | null,
  queries: [] as { table: string; sql: string; params: unknown[] }[],
  writes: [] as { table: string; id: unknown; position: number; sql: string; params: unknown[] }[],
};

const dialect = new PgDialect();

function fakeDb() {
  function selectQuery() {
    const chain: Record<string, unknown> = {};
    let table = "";
    chain.from = (source: unknown) => {
      table = getTableName(source as never);
      return chain;
    };
    chain.where = (condition: unknown) => {
      const q = dialect.sqlToQuery(condition as never);
      state.queries.push({ table, sql: q.sql, params: q.params });
      if (table === "pipeline_stage" && q.sql.includes('"pipeline_stage"."pipeline"')) {
        const key = q.params[1];
        state.filtered = state.rows.filter((row) => row.pipeline === key);
      }
      return chain;
    };
    const result = () => state.filtered ?? state.rows;
    chain.orderBy = () =>
      Promise.resolve(
        [...result()].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
      );
    chain.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown
    ) => Promise.resolve(result()).then(resolve, reject);
    return chain;
  }

  return {
    select: () => selectQuery(),
    transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        update: (source: unknown) => {
          const table = getTableName(source as never);
          return {
            set: (values: { position: number }) => ({
              where: (condition: unknown) => {
                const q = dialect.sqlToQuery(condition as never);
                state.writes.push({
                  id: q.params[q.params.length - 1],
                  position: values.position,
                  sql: q.sql,
                  params: q.params,
                  table,
                });
                return Promise.resolve([]);
              },
            }),
          };
        },
      }),
  };
}

function request(body: unknown) {
  return POST(
    new Request("http://local/api/pipeline/stages/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  state.rows = [];
  state.filtered = null;
  state.queries = [];
  state.writes = [];
  mocks.getDb.mockReturnValue(fakeDb());
  mocks.requireSession.mockResolvedValue({
    userId: "user_1",
    organizationId: "org_1",
    role: "owner",
  });
  mocks.getVisiblePipeline.mockResolvedValue({
    id: "p_1",
    key: "mine",
    name: "Mío",
    ownerUserId: "user_1",
    isSystem: false,
  });
});

describe("POST /api/pipeline/stages/reorder", () => {
  it("devuelve 404 cuando el pipeline no es visible", async () => {
    mocks.getVisiblePipeline.mockResolvedValue(null);

    const response = await request({ pipeline: "ajeno", ids: ["stage_1"] });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "pipeline_not_found" } });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("rechaza ids que no son exactamente las etapas de ese pipeline", async () => {
    state.rows = [
      { id: "stage_1", position: 0, pipeline: "mine" },
      { id: "stage_2", position: 1, pipeline: "mine" },
      { id: "stage_other", position: 0, pipeline: "ajeno" },
    ];

    const withForeign = await request({ pipeline: "mine", ids: ["stage_1", "stage_other"] });
    const missing = await request({ pipeline: "mine", ids: ["stage_1"] });

    expect(withForeign.status).toBe(422);
    expect(missing.status).toBe(422);
    expect(state.writes).toHaveLength(0);
    expect(state.queries.some((q) => q.sql.includes('"pipeline_stage"."pipeline"'))).toBe(true);
    expect(state.queries.some((q) => q.params.includes("mine"))).toBe(true);
  });

  it("asigna posiciones únicas 0..n-1 solo a las etapas del pipeline", async () => {
    state.rows = [
      { id: "stage_1", position: 0, pipeline: "mine" },
      { id: "stage_2", position: 1, pipeline: "mine" },
      { id: "stage_3", position: 2, pipeline: "mine" },
      { id: "stage_other", position: 0, pipeline: "ajeno" },
    ];

    const ids = ["stage_3", "stage_1", "stage_2"];
    const response = await request({ pipeline: "mine", ids });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ pipeline: "mine" });
    expect(state.writes.map((w) => w.position)).toEqual([0, 1, 2]);
    expect(state.writes.map((w) => w.id)).toEqual(ids);
    expect(state.writes.every((w) => w.params.includes("org_1"))).toBe(true);
  });

  it("la respuesta es determinista: etapas ordenadas por posición y id", async () => {
    state.rows = [
      { id: "b", position: 0, pipeline: "mine" },
      { id: "a", position: 0, pipeline: "mine" },
    ];

    const response = await request({ pipeline: "mine", ids: ["a", "b"] });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { stages: { id: string }[] };
    expect(body.stages.map((stage) => stage.id)).toEqual(["a", "b"]);
  });
});
