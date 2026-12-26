import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  getAuth: vi.fn(),
  requireSession: vi.fn(),
}));

vi.mock("@/lib/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/db")>(),
  getDb: mocks.getDb,
}));
vi.mock("@/lib/auth", () => ({ getAuth: mocks.getAuth }));
vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: class extends Error {},
}));

import { GET, POST } from "@/app/api/settings/organizations/route";

const rows: unknown[][] = [];
const updates: Record<string, unknown>[] = [];

function chain(result: unknown[]) {
  const value: Record<string, unknown> = {};
  for (const method of ["from", "innerJoin", "where", "limit", "orderBy"]) value[method] = () => value;
  value.then = (resolve: (result: unknown[]) => unknown) => Promise.resolve(result).then(resolve);
  return value;
}

const inserts: Record<string, unknown>[] = [];
const db = {
  transaction: (work: (tx: unknown) => unknown) => work(db),
  insert: () => ({ values: async (values: Record<string, unknown>) => { inserts.push(values); } }),
  select: () => chain(rows.shift() ?? []),
  update: () => ({
    set: (values: Record<string, unknown>) => {
      updates.push(values);
      return { where: () => Promise.resolve([]) };
    },
  }),
};

function request(body: unknown) {
  return new Request("http://local/api/settings/organizations", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "better-auth.session_token=test" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  rows.length = 0;
  updates.length = 0;
  inserts.length = 0;
  mocks.getDb.mockReturnValue(db);
  mocks.requireSession.mockResolvedValue({ userId: "u_1", organizationId: "org_a", role: "owner" });
  mocks.getAuth.mockReturnValue({ api: { getSession: vi.fn().mockResolvedValue({ user: { id: "u_1", email: "u@e2e.test" }, session: { id: "ses_1" } }) } });
});

describe("organizaciones activas", () => {
  it("lista todos los negocios del usuario y marca el activo", async () => {
    rows.push([{ ownerOfFirst: "u_otro" }]);
    rows.push([
      { id: "org_a", name: "Principal", slug: "principal", role: "owner" },
      { id: "org_b", name: "Honeycat", slug: "honeycat", role: "owner" },
    ]);
    const response = await GET();
    await expect(response.json()).resolves.toEqual({ organizations: [
      { id: "org_a", name: "Principal", slug: "principal", role: "owner", active: true },
      { id: "org_b", name: "Honeycat", slug: "honeycat", role: "owner", active: false },
    ] });
  });

  it("rechaza cambiar a un negocio donde el usuario no tiene membresía", async () => {
    rows.push([], [{ ownerOfFirst: "u_otro" }]);
    const response = await POST(request({ organizationId: "org_b" }));
    expect(response.status).toBe(403);
    expect(updates).toHaveLength(0);
  });

  it("cambia solo la sesión actual cuando la membresía es válida", async () => {
    rows.push([{ organizationId: "org_b" }]);
    const response = await POST(request({ organizationId: "org_b" }));
    expect(response.status).toBe(200);
    expect(updates).toEqual([{ activeOrganizationId: "org_b", updatedAt: expect.any(Date) }]);
  });

  it("quien opera la instancia entra sin ser miembro y queda registrado", async () => {
    rows.push([], [{ ownerOfFirst: "u_1" }], [{ id: "org_b", name: "Honeycat" }]);
    const response = await POST(request({ organizationId: "org_b" }));
    expect(response.status).toBe(200);
    expect(updates).toEqual([{ activeOrganizationId: "org_b", updatedAt: expect.any(Date) }]);
    expect(inserts).toEqual([expect.objectContaining({ action: "organization.enter", actorUserId: "u_1", targetOrganizationId: "org_b" })]);
  });
});
