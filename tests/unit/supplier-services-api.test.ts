import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: { userId: "user_1", organizationId: "org_1", role: "member" },
  getSupplierById: vi.fn(),
  getDb: vi.fn(),
  queryRows: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    withAuth: (handler: (session: typeof mocks.session, ...args: unknown[]) => Promise<Response>) =>
      (...args: unknown[]) => handler(mocks.session, ...args),
  };
});
vi.mock("@/server/suppliers", () => ({ getSupplierById: mocks.getSupplierById }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/db")>(),
  getDb: mocks.getDb,
}));

import { GET, POST } from "@/app/api/suppliers/[id]/services/route";

const context = { params: Promise.resolve({ id: "sup_1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.role = "member";
  mocks.getSupplierById.mockResolvedValue({ id: "sup_1", organizationId: "org_1", archivedAt: null });
  mocks.queryRows = [{
    id: "sps_1",
    organizationId: "org_1",
    supplierId: "sup_1",
    title: "Instalación",
    description: "Instalación estándar",
    costCents: 10_000,
    profitPercentBps: 2_500,
    currency: "MXN",
    active: true,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  }];
  const query = {
    from: () => query,
    where: () => query,
    orderBy: () => query,
    limit: async () => mocks.queryRows,
  };
  mocks.getDb.mockReturnValue({ select: () => query });
});

describe("API de servicios de proveedores", () => {
  it("solo entrega precio sugerido a un asesor", async () => {
    const response = await GET(new Request("https://crm.test/api/suppliers/sup_1/services"), context);
    const body = await response.json() as { services: Array<Record<string, unknown>> };
    expect(response.status).toBe(200);
    expect(body.services[0]).toMatchObject({
      title: "Instalación",
      costCents: null,
      profitPercentBps: null,
      profitCents: null,
      suggestedPriceCents: 12_500,
    });
  });

  it("rechaza crear o modificar el margen desde el rol asesor", async () => {
    const response = await POST(new Request("https://crm.test/api/suppliers/sup_1/services", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Instalación", costCents: 10_000, profitPercentBps: 2_500 }),
    }), context);
    expect(response.status).toBe(403);
    expect(mocks.getSupplierById).not.toHaveBeenCalled();
  });

  it("no deja abrir el catálogo de un proveedor de otra organización", async () => {
    mocks.getSupplierById.mockResolvedValue(null);
    const response = await GET(new Request("https://crm.test/api/suppliers/sup_ajeno/services"), {
      params: Promise.resolve({ id: "sup_ajeno" }),
    });
    expect(response.status).toBe(404);
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});
