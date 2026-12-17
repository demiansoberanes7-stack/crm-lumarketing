import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

/**
 * CRUD de contactos con autorización centralizada por recurso.
 *
 * Se comprueba que los roles existentes siguen pudiendo hacer lo que ya podían
 * (owner/admin todo; member solo sus fichas) y que un rol sin permiso o un
 * recurso ajeno se rechaza sin filtrar datos.
 */

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getDb: vi.fn(),
  recordDiagnostic: vi.fn(),
  getContactById: vi.fn(),
  getContactStage: vi.fn(),
  createContact: vi.fn(),
  updateContact: vi.fn(),
  deleteContact: vi.fn(),
}));

const state = {
  rowsByTable: {} as Record<string, unknown[][]>,
  filters: [] as { table: string; sql: string; params: unknown[] }[],
  role: "owner",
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
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: mocks.recordDiagnostic }));
vi.mock("@/modules/contacts/public", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/contacts/public")>()),
  getContactById: mocks.getContactById,
  getContactStage: mocks.getContactStage,
  createContact: mocks.createContact,
  updateContact: mocks.updateContact,
  deleteContact: mocks.deleteContact,
}));
vi.mock("@/server/leads/contact-pipeline", () => ({
  ensureContactInPipeline: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("@/server/leads/service", () => ({ updateLead: vi.fn() }));

import { GET as listContacts, POST as create } from "@/app/api/contacts/route";
import {
  DELETE,
  GET as getContact,
  PATCH,
} from "@/app/api/contacts/[id]/route";

const contact = (assignedUserId: string | null = "user_1") => ({
  id: "contact_1",
  organizationId: "org_1",
  assignedUserId,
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
  waMarketingOptInAt: null,
  waMarketingOptInSource: null,
});

const params = () => ({ params: Promise.resolve({ id: "contact_1" }) }) as never;
const json = (body: Record<string, unknown>) =>
  new Request("http://local/api/contacts/contact_1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const errOf = (body: unknown) =>
  (body as { error?: { code?: string; message?: string } }).error;

function loginAs(role: string) {
  state.role = role;
  mocks.requireSession.mockResolvedValue({
    userId: "user_1",
    organizationId: "org_1",
    role,
  });
  // La membresía en BD confirma el mismo rol que la sesión.
  state.rowsByTable.member = Array.from({ length: 4 }, () => [
    { organizationId: "org_1", role },
  ]);
}

beforeEach(() => {
  vi.resetAllMocks();
  state.filters = [];
  state.rowsByTable = { lead: [[]], contact: [[contact()]] };
  mocks.getDb.mockReturnValue(fakeDb());
  loginAs("owner");
  mocks.getContactById.mockImplementation(async () => contact());
  mocks.getContactStage.mockResolvedValue(null);
  mocks.createContact.mockResolvedValue({
    ok: true,
    contact: contact(),
    lead: null,
    draft: false,
  });
  mocks.updateContact.mockImplementation(async () => ({ ok: true, contact: contact() }));
  mocks.deleteContact.mockResolvedValue({ ok: true });
});

describe("lectura de contactos por rol", () => {
  it("member ve solo sus contactos", async () => {
    loginAs("member");
    const response = await listContacts(new Request("http://local/api/contacts"));

    expect(response.status).toBe(200);
    const filter = state.filters.find((f) => f.table === "contact");
    expect(filter?.params).toContain("user_1");
  });

  it("owner ve todos los contactos de su empresa", async () => {
    const response = await listContacts(new Request("http://local/api/contacts"));

    expect(response.status).toBe(200);
    const filter = state.filters.find((f) => f.table === "contact");
    expect(filter?.params).toContain("org_1");
    expect(filter?.params).not.toContain("user_1");
  });

  it("rol sin permiso de contactos recibe 403 sin consultar datos", async () => {
    loginAs("guest");
    const response = await listContacts(new Request("http://local/api/contacts"));

    expect(response.status).toBe(403);
    expect(state.filters.some((f) => f.table === "contact")).toBe(false);
  });

  it("member lee su ficha pero no la de otro asesor", async () => {
    loginAs("member");
    mocks.getContactById.mockImplementation(async () => contact("user_1"));
    expect((await getContact(new Request("http://local/api/contacts/contact_1"), params())).status).toBe(200);

    mocks.getContactById.mockImplementation(async () => contact("user_2"));
    const denied = await getContact(new Request("http://local/api/contacts/contact_1"), params());
    expect(denied.status).toBe(404);
  });
});

describe("escritura de contactos por rol", () => {
  it("member crea asignado a sí mismo, pero no a otro asesor", async () => {
    loginAs("member");
    const allowed = await create(new Request("http://local/api/contacts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Ana" }),
    }));
    expect(allowed.status).toBe(201);
    expect(mocks.createContact).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      assignedUserId: "user_1",
    }));

    const denied = await create(new Request("http://local/api/contacts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Ana", assignedUserId: "user_2" }),
    }));
    expect(denied.status).toBe(403);
    expect(errOf(await denied.json())?.message).toBe("No puedes asignar clientes a otro asesor.");
  });

  it("owner crea contactos asignados a otro asesor", async () => {
    const response = await create(new Request("http://local/api/contacts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Ana", assignedUserId: "user_2" }),
    }));
    expect(response.status).toBe(201);
    expect(mocks.createContact).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      assignedUserId: "user_2",
    }));
  });

  it("member actualiza su ficha pero no puede reasignarla", async () => {
    loginAs("member");
    expect((await PATCH(json({ notes: "Seguimiento" }), params())).status).toBe(200);
    expect(mocks.updateContact).toHaveBeenCalled();

    const denied = await PATCH(json({ assignedUserId: "user_2" }), params());
    expect(denied.status).toBe(403);
    expect(errOf(await denied.json())?.message).toBe("Solo administración puede reasignar clientes.");
  });

  it("member no elimina; owner sí", async () => {
    loginAs("member");
    expect((await DELETE(new Request("http://local/api/contacts/contact_1", { method: "DELETE" }), params())).status).toBe(403);
    expect(mocks.deleteContact).not.toHaveBeenCalled();

    loginAs("owner");
    expect((await DELETE(new Request("http://local/api/contacts/contact_1", { method: "DELETE" }), params())).status).toBe(200);
    expect(mocks.deleteContact).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: "org_1" }),
      "contact_1"
    );
  });
});
