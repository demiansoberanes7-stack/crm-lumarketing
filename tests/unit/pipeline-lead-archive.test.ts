import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
const state = {
  leadRows: [] as unknown[][],
  assignmentRows: [] as unknown[][],
  updates: [] as { values: Record<string, unknown>; sql: string; params: unknown[] }[],
};

function fakeDb() {
  const db = {
    select: () => {
      const chain: Record<string, unknown> = {};
      let table = "";
      let limitedRows: unknown[] = [];
      chain.from = (source: unknown) => {
        table = getTableName(source as never);
        return chain;
      };
      chain.innerJoin = () => chain;
      chain.where = () => chain;
      chain.orderBy = () => chain;
      chain.limit = () => {
        limitedRows =
          table === "lead"
            ? state.leadRows.shift() ?? []
            : table === "lead_asignacion_evento"
              ? state.assignmentRows.shift() ?? []
              : [];
        chain.then = (resolve: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve(limitedRows).then(resolve, reject);
        return chain;
      };
      chain.for = () => Promise.resolve(limitedRows);
      return chain;
    },
    update: (tableObject: unknown) => {
      const table = getTableName(tableObject as never);
      return {
        set: (values: Record<string, unknown>) => ({
          where: (condition: unknown) => {
            const query = new PgDialect().sqlToQuery(condition as never);
            if (table === "lead") state.updates.push({ values, sql: query.sql, params: query.params });
            return Promise.resolve([]);
          },
        }),
      };
    },
    transaction: async (run: (tx: unknown) => unknown) => run(db),
  };
  return db;
}

vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));

import { archiveLeadFromPipeline } from "@/server/leads/service";

const ownerSession = { userId: "user_1", organizationId: "org_1", role: "owner" };
const advisorSession = { userId: "advisor_1", organizationId: "org_1", role: "advisor" };

beforeEach(() => {
  vi.clearAllMocks();
  state.leadRows = [];
  state.assignmentRows = [];
  state.updates = [];
  mocks.getDb.mockReturnValue(fakeDb());
});

describe("archiveLeadFromPipeline", () => {
  it("archiva solo la oportunidad del tenant, no borra el contacto ni el lead", async () => {
    state.leadRows = [[{ lead: { id: "lead_1", archivedAt: null }, stage: { pipelineKey: "inmobiliario" } }]];

    await expect(archiveLeadFromPipeline({ session: ownerSession, leadId: "lead_1" }))
      .resolves.toEqual({ ok: true });

    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]?.values).toEqual({
      archivedAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    expect(state.updates[0]?.sql).toContain('"lead"."organization_id"');
    expect(state.updates[0]?.params).toContain("org_1");
    expect(state.updates[0]?.params).toContain("lead_1");
    expect(state.updates[0]?.sql).toContain('"lead"."archived_at" is null');
  });

  it("repetir el retiro es idempotente y no borra el cliente", async () => {
    state.leadRows = [[{ lead: { id: "lead_1", archivedAt: new Date() }, stage: { pipelineKey: "inmobiliario" } }]];

    await expect(archiveLeadFromPipeline({ session: ownerSession, leadId: "lead_1" }))
      .resolves.toEqual({ ok: true });
    expect(state.updates).toHaveLength(0);
  });

  it("no encuentra ni toca una oportunidad ajena o inexistente", async () => {
    state.leadRows = [[]];

    await expect(archiveLeadFromPipeline({ session: ownerSession, leadId: "lead_other" }))
      .resolves.toEqual({ ok: false, code: "not_found" });
    expect(state.updates).toHaveLength(0);
  });

  it("impide que un asesor archive la oportunidad de otro asesor", async () => {
    state.leadRows = [[{ lead: { id: "lead_1", archivedAt: null }, stage: { pipelineKey: "inmobiliario" } }]];
    state.assignmentRows = [[{ assignedUserId: "advisor_2" }]];

    await expect(archiveLeadFromPipeline({ session: advisorSession, leadId: "lead_1" }))
      .resolves.toEqual({ ok: false, code: "forbidden" });
    expect(state.updates).toHaveLength(0);
  });
});
