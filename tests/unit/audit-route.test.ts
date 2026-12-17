import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({
  UnauthorizedError: class extends Error {},
  requireSession: vi.fn(),
  getDb: vi.fn(),
  recordDiagnostic: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: mocks.UnauthorizedError,
}));
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: mocks.recordDiagnostic }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));

import { GET } from "@/app/api/settings/audit/route";

const state = {
  rows: [] as Record<string, unknown>[],
  query: null as { sql: string; params: unknown[] } | null,
};

function fakeDb() {
  return {
    select: () => {
      const chain: Record<string, unknown> = {};
      chain.from = () => chain;
      chain.where = (condition: unknown) => {
        state.query = new PgDialect().sqlToQuery(condition as never);
        return chain;
      };
      chain.orderBy = () => chain;
      chain.limit = () => chain;
      chain.offset = () => Promise.resolve(state.rows);
      return chain;
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  state.rows = [];
  state.query = null;
  mocks.getDb.mockReturnValue(fakeDb());
  mocks.requireSession.mockResolvedValue({
    userId: "user_1",
    organizationId: "org_1",
    role: "owner",
  });
});

describe("consulta administrativa de auditoría", () => {
  it("sin sesión responde 401", async () => {
    mocks.requireSession.mockRejectedValue(new mocks.UnauthorizedError());
    const response = await GET(new Request("http://local/api/settings/audit"));
    expect(response.status).toBe(401);
  });

  it("un member no puede consultar la auditoría", async () => {
    mocks.requireSession.mockResolvedValue({
      userId: "user_1",
      organizationId: "org_1",
      role: "member",
    });
    const response = await GET(new Request("http://local/api/settings/audit"));
    expect(response.status).toBe(403);
  });

  it("owner consulta solo su empresa y con filtros validados", async () => {
    state.rows = [{ id: "aud_1", action: "contact.updated" }];
    const response = await GET(
      new Request("http://local/api/settings/audit?resourceType=contact&limit=10&offset=5")
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { records: unknown[]; limit: number; offset: number };
    expect(body.records).toHaveLength(1);
    expect(body.limit).toBe(10);
    expect(body.offset).toBe(5);
    expect(state.query?.params).toContain("org_1");
    expect(state.query?.params).toContain("contact");
  });

  it("rechaza resultado y fecha inválidos sin consultar la BD", async () => {
    const badResult = await GET(
      new Request("http://local/api/settings/audit?result=banana")
    );
    expect(badResult.status).toBe(422);

    const badDate = await GET(
      new Request("http://local/api/settings/audit?from=no-es-fecha")
    );
    expect(badDate.status).toBe(422);
    expect(state.query).toBeNull();
  });
});
