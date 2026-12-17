import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

/**
 * Integración controlada del contexto empresarial en contactos.
 *
 * Cubre el camino que el frontend NO puede torcer: el negocio se toma de la
 * sesión y se confirma en `member`; un `organizationId` en la query se rechaza,
 * y una membresía ajena nunca habilita la empresa de la sesión.
 */

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getDb: vi.fn(),
  recordDiagnostic: vi.fn(),
}));

const state = {
  rowsByTable: {} as Record<string, unknown[][]>,
  filters: [] as { table: string; sql: string; params: unknown[] }[],
};

function fakeDb() {
  return {
    select: () => {
      const chain: Record<string, unknown> = {};
      let table = "";
      const rows = () => state.rowsByTable[table]?.shift() ?? [];
      chain.from = (source: unknown) => {
        table = getTableName(source as never);
        return chain;
      };
      chain.innerJoin = () => chain;
      chain.where = (condition: unknown) => {
        const query = new PgDialect().sqlToQuery(condition as never);
        state.filters.push({ table, sql: query.sql, params: query.params });
        return chain;
      };
      chain.orderBy = () => chain;
      chain.limit = () => Promise.resolve(rows());
      (chain as { then: unknown }).then = (resolve: (value: unknown) => void) =>
        Promise.resolve(rows()).then(resolve);
      return chain;
    },
  };
}

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));
vi.mock("@/server/diagnostics/logger", () => ({
  recordDiagnostic: mocks.recordDiagnostic,
}));

import { GET } from "@/app/api/contacts/route";

const contactRow = {
  id: "contact_1",
  organizationId: "org_1",
  name: "Ana",
  phone: null,
  notes: null,
  channel: "whatsapp",
  archivedAt: null,
  customerSince: null,
  customerStatus: null,
  source: null,
  purchaseProduct: null,
  purchaseDate: null,
  purchaseAmountCents: null,
  medium: null,
  mediumDetail: null,
  ficha: null,
  isDraft: false,
  assignedUserId: null,
  waMarketingOptInAt: null,
  waMarketingOptInSource: null,
};

const errorOf = (body: unknown) =>
  (body as { error?: { code?: string; message?: string } }).error;

beforeEach(() => {
  vi.clearAllMocks();
  state.filters = [];
  state.rowsByTable = {
    member: [[{ organizationId: "org_1", role: "owner" }]],
    lead: [[]],
    contact: [[contactRow]],
  };
  mocks.getDb.mockReturnValue(fakeDb());
  mocks.requireSession.mockResolvedValue({
    userId: "user_1",
    organizationId: "org_1",
    role: "owner",
  });
});

describe("contactos con contexto empresarial verificado", () => {
  it("acceso autorizado: consulta solo la empresa de la sesión y confirma la membresía", async () => {
    const response = await GET(new Request("http://local/api/contacts"));

    expect(response.status).toBe(200);
    const memberFilter = state.filters.find((f) => f.table === "member");
    expect(memberFilter?.params).toContain("user_1");
    expect(memberFilter?.params).toContain("org_1");
    const contactFilter = state.filters.find((f) => f.table === "contact");
    expect(contactFilter?.params).toContain("org_1");
    expect(contactFilter?.params).not.toContain("org_2");
  });

  it("acceso cruzado: un organizationId del frontend se rechaza sin consultar contactos", async () => {
    const response = await GET(new Request("http://local/api/contacts?organizationId=org_2"));
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(errorOf(body)?.code).toBe("cross_organization");
    expect(state.filters.some((f) => f.table === "contact")).toBe(false);
    expect(state.filters.some((f) => f.table === "lead")).toBe(false);
  });

  it("membresía ausente: la empresa de la sesión no basta para entrar", async () => {
    state.rowsByTable.member = [[]];

    const response = await GET(new Request("http://local/api/contacts"));
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(errorOf(body)?.code).toBe("no_membership");
    expect(state.filters.some((f) => f.table === "contact")).toBe(false);
  });

  it("membresía de otra empresa no habilita la empresa activa", async () => {
    state.rowsByTable.member = [[{ organizationId: "org_2", role: "owner" }]];

    const response = await GET(new Request("http://local/api/contacts"));
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(errorOf(body)?.code).toBe("no_membership");
    expect(state.filters.some((f) => f.table === "contact")).toBe(false);
  });

  it("un contactId ajeno sigue filtrado por la empresa de la sesión", async () => {
    const response = await GET(new Request("http://local/api/contacts?contactId=contact_de_org_2"));

    expect(response.status).toBe(200);
    const contactFilter = state.filters.find((f) => f.table === "contact");
    expect(contactFilter?.params).toContain("org_1");
    expect(contactFilter?.params).toContain("contact_de_org_2");
    expect(contactFilter?.params).not.toContain("org_2");
  });
});
