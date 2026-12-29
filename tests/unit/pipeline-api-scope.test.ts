import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  recordDiagnostic: vi.fn(),
  getDb: vi.fn(),
  getVisiblePipeline: vi.fn(),
  listPipelineStages: vi.fn(),
  firstPipelineStage: vi.fn(),
  leadPipeline: vi.fn(),
  ensurePipelineSchema: vi.fn(),
  ensureReadSchema: vi.fn(),
  relocateLeadsFromStage: vi.fn(),
  updateLead: vi.fn(),
  getBranding: vi.fn(),
  getBusinessSettings: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: mocks.recordDiagnostic }));
vi.mock("@/server/pipelines", () => ({ getVisiblePipeline: mocks.getVisiblePipeline }));
vi.mock("@/server/leads/pipeline", () => ({
  listPipelineStages: mocks.listPipelineStages,
  firstPipelineStage: mocks.firstPipelineStage,
  leadPipeline: mocks.leadPipeline,
}));
vi.mock("@/server/leads/pipeline-schema", () => ({
  ensurePipelineSchema: mocks.ensurePipelineSchema,
}));
vi.mock("@/server/read-schema", () => ({ ensureReadSchema: mocks.ensureReadSchema }));
vi.mock("@/server/leads/stage-history", () => ({
  relocateLeadsFromStage: mocks.relocateLeadsFromStage,
}));
vi.mock("@/server/leads/service", () => ({
  updateLead: mocks.updateLead,
  archiveLeadFromPipeline: vi.fn(),
}));
vi.mock("@/server/branding", () => ({ getBranding: mocks.getBranding }));
vi.mock("@/server/business-settings", () => ({ getBusinessSettings: mocks.getBusinessSettings }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));

import { GET as boardGET } from "@/app/api/pipeline/board/route";
import { GET as stagesGET } from "@/app/api/pipeline/stages/route";
import { GET as statsGET } from "@/app/api/pipeline/stats/route";
import {
  DELETE as stageDELETE,
  PATCH as stagePATCH,
} from "@/app/api/pipeline/stages/[id]/route";
import { PATCH as leadPATCH } from "@/app/api/pipeline/leads/[id]/route";

const dialect = new PgDialect();
const visible = {
  id: "p_1",
  key: "mine",
  name: "Mío",
  ownerUserId: "user_1",
  isSystem: false,
};

const state = {
  stageRows: [] as Record<string, unknown>[],
  leadRows: [] as Record<string, unknown>[],
  quoteRows: [] as Record<string, unknown>[],
  joins: [] as { from: string; table: string; sql: string; params: unknown[] }[],
  queries: [] as { table: string; sql: string; params: unknown[] }[],
  writes: [] as { table: string; values: Record<string, unknown>; sql: string; params: unknown[] }[],
  deletes: [] as { table: string; sql: string; params: unknown[] }[],
};

function fakeDb() {
  function selectQuery() {
    const chain: Record<string, unknown> = {};
    let table = "";
    let rows: Record<string, unknown>[] = [];
    chain.from = (source: unknown) => {
      table = getTableName(source as never);
      if (table === "pipeline_stage") rows = state.stageRows;
      if (table === "lead") rows = state.leadRows;
      if (table === "quote") rows = state.quoteRows;
      return chain;
    };
    chain.where = (condition: unknown) => {
      const q = dialect.sqlToQuery(condition as never);
      state.queries.push({ table, sql: q.sql, params: q.params });
      if (table === "pipeline_stage" && q.sql.includes('"pipeline_stage"."pipeline"')) {
        rows = rows.filter((row) => row.pipeline === q.params[1]);
      } else if (table === "pipeline_stage" && q.sql.includes('"pipeline_stage"."id"')) {
        rows = rows.filter((row) => q.params.includes(row.id));
      }
      return chain;
    };
    chain.innerJoin = (source: unknown, condition: unknown) => {
      const q = dialect.sqlToQuery(condition as never);
      state.joins.push({ from: table, table: getTableName(source as never), sql: q.sql, params: q.params });
      return chain;
    };
    chain.leftJoin = () => chain;
    chain.orderBy = () => Promise.resolve(rows);
    chain.limit = () => Promise.resolve(rows.slice(0, 1));
    chain.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown
    ) => Promise.resolve(rows).then(resolve, reject);
    return chain;
  }

  const update = (source: unknown) => {
    const table = getTableName(source as never);
    return {
      set: (values: Record<string, unknown>) => ({
        where: (condition: unknown) => {
          const q = dialect.sqlToQuery(condition as never);
          state.writes.push({ table, values, sql: q.sql, params: q.params });
          return Promise.resolve([]);
        },
      }),
    };
  };
  const remove = (source: unknown) => {
    const table = getTableName(source as never);
    return {
      where: (condition: unknown) => {
        const q = dialect.sqlToQuery(condition as never);
        state.deletes.push({ table, sql: q.sql, params: q.params });
        return Promise.resolve([]);
      },
    };
  };

  return {
    select: () => selectQuery(),
    update,
    delete: remove,
    transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({ update, delete: remove }),
  };
}

function json(body: unknown) {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.stageRows = [];
  state.leadRows = [];
  state.quoteRows = [];
  state.queries = [];
  state.writes = [];
  state.deletes = [];
  mocks.getDb.mockReturnValue(fakeDb());
  mocks.requireSession.mockResolvedValue({
    userId: "user_1",
    organizationId: "org_1",
    role: "owner",
  });
  mocks.getVisiblePipeline.mockResolvedValue(visible);
  mocks.listPipelineStages.mockResolvedValue([
    { id: "s1", name: "Nuevo", position: 0, kind: "open", pipeline: "mine" },
  ]);
  mocks.firstPipelineStage.mockResolvedValue({ id: "s1" });
  mocks.leadPipeline.mockResolvedValue("prospectos");
  mocks.updateLead.mockResolvedValue({ ok: true, lead: { id: "lead_1" } });
  mocks.relocateLeadsFromStage.mockResolvedValue(undefined);
  mocks.getBranding.mockResolvedValue({ currency: "MXN" });
  mocks.getBusinessSettings.mockResolvedValue({ commissionRateBps: 0 });
});

describe("pipelines invisibles devuelven 404", () => {
  it("board", async () => {
    mocks.getVisiblePipeline.mockResolvedValue(null);
    const response = await boardGET(new Request("http://local/api/pipeline/board?pipeline=ajeno"));
    expect(response.status).toBe(404);
    expect(mocks.listPipelineStages).not.toHaveBeenCalled();
  });

  it("stages", async () => {
    mocks.getVisiblePipeline.mockResolvedValue(null);
    const response = await stagesGET(new Request("http://local/api/pipeline/stages?pipeline=ajeno"));
    expect(response.status).toBe(404);
    expect(mocks.listPipelineStages).not.toHaveBeenCalled();
  });

  it("stats", async () => {
    mocks.getVisiblePipeline.mockResolvedValue(null);
    const response = await statsGET(new Request("http://local/api/pipeline/stats?pipeline=ajeno"));
    expect(response.status).toBe(404);
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("stages/[id]", async () => {
    mocks.getVisiblePipeline.mockResolvedValue(null);
    state.stageRows = [{ id: "s1", pipeline: "ajeno" }];
    const response = await stagePATCH(
      new Request("http://local/api/pipeline/stages/s1", json({ name: "Cambio" })),
      { params: Promise.resolve({ id: "s1" }) }
    );
    expect(response.status).toBe(404);
    expect(state.writes).toHaveLength(0);
  });

  it("leads/[id] al mover a un pipeline destino invisible", async () => {
    mocks.getVisiblePipeline.mockResolvedValue(null);
    const response = await leadPATCH(
      new Request("http://local/api/pipeline/leads/lead_1", json({ pipeline: "ajeno" })),
      { params: Promise.resolve({ id: "lead_1" }) }
    );
    expect(response.status).toBe(404);
    expect(mocks.updateLead).not.toHaveBeenCalled();
  });
});

describe("board y stats filtran por el pipeline resuelto", () => {
  it("board usa la clave resuelta y filtra las tarjetas por pipeline", async () => {
    const response = await boardGET(new Request("http://local/api/pipeline/board?pipeline=mine"));
    expect(response.status).toBe(200);
    expect(mocks.listPipelineStages).toHaveBeenCalledWith("org_1", "mine");
    expect(state.queries.some((q) => q.sql.includes('"pipeline_stage"."pipeline"') && q.params.includes("mine"))).toBe(true);
  });

  it("stats cuenta solo leads de las etapas del pipeline", async () => {
    state.joins = [];
    state.leadRows = [{ leads: 4, won: 3 }];
    state.quoteRows = [{ value: 2 }];

    const response = await statsGET(new Request("http://local/api/pipeline/stats?pipeline=mine"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ pipeline: "mine", leads: 4, won: 3, quotes: 2 });
    // La unión con las etapas es la que deja fuera los leads de otro pipeline y de otro negocio.
    const stages = state.joins.find((join) => join.from === "lead" && join.table === "pipeline_stage");
    expect(stages?.sql).toContain('"pipeline_stage"."id" = "lead"."stage_id"');
    expect(stages?.sql).toContain('"pipeline_stage"."pipeline" =');
    expect(stages?.params).toEqual(["org_1", "mine"]);
    expect(state.queries.find((q) => q.table === "lead")?.params).toContain("org_1");
  });
});

describe("stages/[id]", () => {
  it("no borra la última etapa: evita que ensurePipelineStages la resembre", async () => {
    state.stageRows = [{ id: "s1", pipeline: "mine", position: 0 }];
    state.leadRows = [{ n: 0 }];

    const response = await stageDELETE(
      new Request("http://local/api/pipeline/stages/s1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "s1" }) }
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "last_stage" } });
    expect(state.deletes).toHaveLength(0);
  });

  it("rechaza un moveTo de otro pipeline", async () => {
    state.stageRows = [
      { id: "s1", pipeline: "mine", position: 0 },
      { id: "s2", pipeline: "mine", position: 1 },
      { id: "s3", pipeline: "ajeno", position: 0 },
    ];
    state.leadRows = [{ n: 2 }];

    const response = await stageDELETE(
      new Request("http://local/api/pipeline/stages/s1?moveTo=s3", { method: "DELETE" }),
      { params: Promise.resolve({ id: "s1" }) }
    );

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "invalid_move_to" } });
    expect(mocks.relocateLeadsFromStage).not.toHaveBeenCalled();
  });

  it("renumera el pipeline completo al cambiar la posición", async () => {
    state.stageRows = [
      { id: "s1", pipeline: "mine", position: 0 },
      { id: "s2", pipeline: "mine", position: 1 },
      { id: "s3", pipeline: "mine", position: 2 },
    ];

    const response = await stagePATCH(
      new Request("http://local/api/pipeline/stages/s1", json({ position: 2, name: "Renombrada" })),
      { params: Promise.resolve({ id: "s1" }) }
    );

    expect(response.status).toBe(200);
    expect(state.writes).toHaveLength(3);
    expect(state.writes.every((w) => Object.prototype.hasOwnProperty.call(w.values, "position"))).toBe(true);
    expect(state.writes.filter((w) => w.values.name !== undefined)).toHaveLength(1);
    const positions = state.writes.map((w) => w.values.position);
    expect(new Set(positions).size).toBe(3);
    expect(positions).toEqual(expect.arrayContaining([0, 1, 2]));
  });
});
