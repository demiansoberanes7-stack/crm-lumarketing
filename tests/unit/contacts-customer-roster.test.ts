import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  recordDiagnostic: vi.fn().mockImplementation(async (input: { error?: unknown }) => {
    if (input.error instanceof Error) console.error(input.error);
  }),
  getDb: vi.fn(),
  createContact: vi.fn(),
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
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: mocks.recordDiagnostic }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));
vi.mock("@/server/contacts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/contacts")>()),
  createContact: mocks.createContact,
}));

import { GET, POST } from "@/app/api/contacts/route";

beforeEach(() => {
  vi.resetAllMocks();
  state.filters = [];
  state.rowsByTable = {
    lead: [[]],
    contact: [[{
      id: "contact_1",
      organizationId: "org_1",
      name: "Ana Cliente",
      phone: "5215512345678",
      notes: null,
      channel: "whatsapp",
      archivedAt: null,
      customerSince: new Date("2026-11-01T00:00:00.000Z"),
      source: "referido",
      purchaseProduct: null,
      purchaseDate: null,
      purchaseAmountCents: null,
      medium: null,
      mediumDetail: null,
      ficha: null,
      waMarketingOptInAt: null,
      waMarketingOptInSource: null,
    }]],
  };
  mocks.getDb.mockReturnValue(fakeDb());
  mocks.requireSession.mockResolvedValue({ userId: "user_1", organizationId: "org_1", role: "owner" });
  mocks.recordDiagnostic.mockImplementation(async (input: { error?: unknown }) => {
    if (input.error instanceof Error) console.error(input.error);
  });
});

describe("Clientes: cartera persistente", () => {
  it("incluye al cliente aunque ya no tenga un lead activo en el Pipeline", async () => {
    const response = await GET(new Request("http://local/api/contacts?won=1"));

    expect(response.status, JSON.stringify(await response.clone().json())).toBe(200);
    const body = (await response.json()) as { contacts: { id: string; stageName: string | null }[] };
    expect(body.contacts).toHaveLength(1);
    expect(body.contacts[0]?.id).toBe("contact_1");
    expect(body.contacts[0]?.stageName).toBeNull();
    const contactFilter = state.filters.find((filter) => filter.table === "contact");
    expect(contactFilter?.sql).toContain('"contact"."customer_since" is not null');
    expect(state.rowsByTable.lead).toEqual([]);
  });

  it("permite filtrar las fichas guardadas como borrador", async () => {
    const response = await GET(new Request("http://local/api/contacts?draft=true"));

    expect(response.status).toBe(200);
    const contactFilter = state.filters.find((filter) => filter.table === "contact");
    expect(contactFilter?.sql).toContain('"contact"."is_draft" =');
    expect(contactFilter?.params).toContain(true);
  });

  it("pagina por cursor y solo consulta etapa para los contactos de la página", async () => {
    const makeRow = (id: string, updatedAt: string, cursorUpdatedAt: string) => ({
      id,
      organizationId: "org_1",
      channel: "whatsapp",
      waIdentity: `wa:${id}`,
      name: id,
      phone: null,
      notes: null,
      rfc: null,
      address: null,
      birthDate: null,
      birthPlace: null,
      occupation: null,
      maritalStatus: null,
      ficha: null,
      source: null,
      purchaseProduct: null,
      purchaseDate: null,
      purchaseAmountCents: null,
      medium: null,
      mediumDetail: null,
      customerSince: null,
      customerStatus: null,
      isDraft: false,
      commissionRateBps: null,
      archivedAt: null,
      assignedUserId: null,
      waMarketingOptInAt: null,
      waMarketingOptInSource: null,
      waMarketingOptInBy: null,
      createdBy: null,
      assignedAt: null,
      createdAt: new Date(updatedAt),
      updatedAt: new Date(updatedAt),
      cursorUpdatedAt,
    });
    const newest = makeRow("contact_b", "2026-11-02T00:00:00.000Z", "2026-11-02 00:00:00.000000");
    const next = makeRow("contact_a", "2026-11-01T00:00:00.000Z", "2026-11-01 00:00:00.000000");
    state.rowsByTable = { lead: [[]], contact: [[newest, next], [next]] };

    const firstResponse = await GET(new Request("http://local/api/contacts?limit=1"));
    const first = await firstResponse.json() as { contacts: { id: string }[]; nextCursor: string | null };
    expect(first.contacts.map((contact) => contact.id)).toEqual(["contact_b"]);
    expect(first.nextCursor).toBeTruthy();

    const secondResponse = await GET(new Request(`http://local/api/contacts?limit=1&cursor=${first.nextCursor}`));
    const second = await secondResponse.json() as { contacts: { id: string }[]; nextCursor: string | null };
    expect(second.contacts.map((contact) => contact.id)).toEqual(["contact_a"]);
    expect(second.nextCursor).toBeNull();
    const leadQueries = state.filters.filter((filter) => filter.table === "lead");
    expect(leadQueries[0]?.params).toContain("contact_b");
    expect(leadQueries[0]?.params).not.toContain("contact_a");
    expect(leadQueries[1]?.params).toContain("contact_a");
  });

  it("rechaza límites y cursores inválidos", async () => {
    expect((await GET(new Request("http://local/api/contacts?limit=201"))).status).toBe(400);
    expect((await GET(new Request("http://local/api/contacts?limit=20&cursor=invalid"))).status).toBe(400);
  });

  it("pagina por cursor estable y conserva el contrato legado sin paginación", async () => {
    const makeRow = (id: string, updatedAt: string, cursorUpdatedAt: string) => ({
      id,
      organizationId: "org_1",
      channel: "whatsapp",
      waIdentity: `wa:${id}`,
      name: id,
      phone: null,
      notes: null,
      rfc: null,
      address: null,
      birthDate: null,
      birthPlace: null,
      occupation: null,
      maritalStatus: null,
      ficha: null,
      source: null,
      purchaseProduct: null,
      purchaseDate: null,
      purchaseAmountCents: null,
      medium: null,
      mediumDetail: null,
      customerSince: null,
      customerStatus: null,
      isDraft: false,
      commissionRateBps: null,
      archivedAt: null,
      assignedUserId: null,
      waMarketingOptInAt: null,
      waMarketingOptInSource: null,
      waMarketingOptInBy: null,
      createdBy: null,
      assignedAt: null,
      createdAt: new Date(updatedAt),
      updatedAt: new Date(updatedAt),
      cursorUpdatedAt,
    });
    const newest = makeRow("contact_b", "2026-11-02T00:00:00.000Z", "2026-11-02 00:00:00.000000");
    const next = makeRow("contact_a", "2026-11-01T00:00:00.000Z", "2026-11-01 00:00:00.000000");
    state.rowsByTable = { lead: [[]], contact: [[newest, next], [next]] };

    const firstResponse = await GET(new Request("http://local/api/contacts?limit=1"));
    const first = await firstResponse.json() as { contacts: { id: string }[]; nextCursor: string | null };
    expect(first.contacts.map((contact) => contact.id)).toEqual(["contact_b"]);
    expect(first.nextCursor).toBeTruthy();

    const secondResponse = await GET(new Request(`http://local/api/contacts?limit=1&cursor=${first.nextCursor}`));
    const second = await secondResponse.json() as { contacts: { id: string }[]; nextCursor: string | null };
    expect(second.contacts.map((contact) => contact.id)).toEqual(["contact_a"]);
    expect(second.nextCursor).toBeNull();
    const stageQueries = state.filters.filter((filter) => filter.table === "lead");
    expect(stageQueries[0]?.params).toContain("contact_b");
    expect(stageQueries[0]?.params).not.toContain("contact_a");
    expect(stageQueries[1]?.params).toContain("contact_a");
  });

  it("rechaza límites y cursores mal formados", async () => {
    expect((await GET(new Request("http://local/api/contacts?limit=201"))).status).toBe(400);
    expect((await GET(new Request("http://local/api/contacts?limit=20&cursor=invalid"))).status).toBe(400);
  });

  it("acepta el alta parcial y la conserva explícitamente como borrador", async () => {
    mocks.createContact.mockResolvedValue({
      ok: true,
      contact: { id: "contact_draft", name: "Borrador" },
      lead: null,
      draft: true,
    });
    const response = await POST(new Request("http://local/api/contacts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ draft: true, name: "", phone: "", isCustomer: true }),
    }));

    expect(response.status).toBe(201);
    expect(mocks.createContact).toHaveBeenCalledWith(expect.objectContaining({
      name: "",
      phone: "",
      isCustomer: true,
      isDraft: true,
    }));
    expect(await response.json()).toMatchObject({ draft: true, lead: null });
  });
});
