import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class UnauthorizedError extends Error {}
  return {
    UnauthorizedError,
    requireSession: vi.fn(),
    canEditProperty: vi.fn(),
    listPartes: vi.fn(),
    createParte: vi.fn(),
    getParte: vi.fn(),
    patchParte: vi.fn(),
    revealParte: vi.fn(),
    assignParteToProperty: vi.fn(),
    removeParteFromProperty: vi.fn(),
    listPropertyOwners: vi.fn(),
  };
});

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: mocks.UnauthorizedError,
}));
vi.mock("@/server/partes/service", () => ({
  listPartes: mocks.listPartes,
  createParte: mocks.createParte,
  getParte: mocks.getParte,
  patchParte: mocks.patchParte,
  revealParte: mocks.revealParte,
  assignParteToProperty: mocks.assignParteToProperty,
  removeParteFromProperty: mocks.removeParteFromProperty,
  listPropertyOwners: mocks.listPropertyOwners,
}));
vi.mock("@/server/propiedades/service", () => ({
  canEditProperty: mocks.canEditProperty,
}));

import { GET, POST } from "@/app/api/partes/route";
import { GET as GET_ONE, PATCH } from "@/app/api/partes/[id]/route";
import { POST as POST_REVEAL } from "@/app/api/partes/[id]/revelar/route";
import {
  GET as GET_OWNERS,
  POST as POST_OWNER,
} from "@/app/api/propiedades/[id]/titulares/route";
import { DELETE as DELETE_OWNER } from "@/app/api/propiedades/[id]/titulares/[parteId]/route";

const context = (id = "pin_1") => ({ params: Promise.resolve({ id }) }) as never;
const ownerContext = (id = "prop_1", parteId = "pin_1") =>
  ({ params: Promise.resolve({ id, parteId }) }) as never;
const json = (method: string, body: unknown, url = "http://local/api/partes") =>
  new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

function useSession(role = "owner") {
  mocks.requireSession.mockResolvedValue({
    userId: "user_1",
    organizationId: "org_session",
    role,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  useSession();
  mocks.listPartes.mockResolvedValue([]);
  mocks.createParte.mockResolvedValue({ ok: true, parte: { id: "pin_new" } });
  mocks.getParte.mockResolvedValue({ id: "pin_1" });
  mocks.patchParte.mockResolvedValue({ ok: true, parte: { id: "pin_1" } });
  mocks.revealParte.mockResolvedValue({ ok: true, rfc: "XEXX060114HNLLRR09" });
  mocks.assignParteToProperty.mockResolvedValue({ ok: true, id: "pti_1", created: true });
  mocks.removeParteFromProperty.mockResolvedValue(true);
  mocks.listPropertyOwners.mockResolvedValue([]);
  mocks.canEditProperty.mockResolvedValue(true);
});

describe("partes inmobiliarias", () => {
  it("lista partes con límite/offset y búsqueda", async () => {
    const response = await GET(
      new Request("http://local/api/partes?limit=25&offset=10&q=perez")
    );
    expect(response.status).toBe(200);
    expect(mocks.listPartes).toHaveBeenCalledWith("org_session", {
      limit: 25,
      offset: 10,
      q: "perez",
    });
  });

  it("crea parte como administrador", async () => {
    const response = await POST(
      json("POST", { name: "Ana Pérez", kind: "fisica", rfc: "PEXA900101ABC" })
    );
    expect(response.status).toBe(201);
    expect(mocks.createParte).toHaveBeenCalledWith({
      organizationId: "org_session",
      userId: "user_1",
      data: { name: "Ana Pérez", kind: "fisica", rfc: "PEXA900101ABC" },
    });
  });

  it("asesor no puede crear, editar ni revelar", async () => {
    useSession("member");
    const create = await POST(
      json("POST", { name: "Ana Pérez", kind: "fisica" })
    );
    expect(create.status).toBe(403);
    expect(mocks.createParte).not.toHaveBeenCalled();

    const patch = await PATCH(json("PATCH", { name: "Ana Pérez" }), context());
    expect(patch.status).toBe(403);
    expect(mocks.patchParte).not.toHaveBeenCalled();

    const reveal = await POST_REVEAL(
      json("POST", { fields: ["rfc"], reason: "contrato" }, "http://local/api/partes/pin_1/revelar"),
      context()
    );
    expect(reveal.status).toBe(403);
    expect(mocks.revealParte).not.toHaveBeenCalled();
  });

  it("revela datos fiscales solo como administrador y con motivo", async () => {
    const response = await POST_REVEAL(
      json(
        "POST",
        { fields: ["rfc", "curp"], reason: "Validación de contrato" },
        "http://local/api/partes/pin_1/revelar"
      ),
      context()
    );
    expect(response.status).toBe(200);
    expect(mocks.revealParte).toHaveBeenCalledWith({
      organizationId: "org_session",
      actorUserId: "user_1",
      parteId: "pin_1",
      fields: ["rfc", "curp"],
      reason: "Validación de contrato",
    });
  });

  it("obtiene y edita parte con tenant", async () => {
    const response = await GET_ONE(new Request("http://local/api/partes/pin_1"), context());
    expect(response.status).toBe(200);
    expect(mocks.getParte).toHaveBeenCalledWith("org_session", "pin_1");
  });
});

describe("titulares de propiedad", () => {
  it("lista titulares tras validar acceso a la propiedad", async () => {
    const response = await GET_OWNERS(
      new Request("http://local/api/propiedades/prop_1/titulares"),
      ownerContext()
    );
    expect(response.status).toBe(200);
    expect(mocks.canEditProperty).toHaveBeenCalledWith(
      "org_session",
      { userId: "user_1", organizationId: "org_session", role: "owner" },
      "prop_1"
    );
    expect(mocks.listPropertyOwners).toHaveBeenCalledWith("org_session", "prop_1");
  });

  it("asigna titular como administrador", async () => {
    const response = await POST_OWNER(
      json(
        "POST",
        { parteId: "pin_1", ownershipPercent: 60 },
        "http://local/api/propiedades/prop_1/titulares"
      ),
      ownerContext()
    );
    expect(response.status).toBe(201);
    expect(mocks.assignParteToProperty).toHaveBeenCalledWith({
      organizationId: "org_session",
      propertyId: "prop_1",
      parteId: "pin_1",
      userId: "user_1",
      ownershipPercent: 60,
      validFrom: null,
      validTo: null,
    });
  });

  it("asesor no puede asignar ni retirar titulares", async () => {
    useSession("member");
    const assign = await POST_OWNER(
      json(
        "POST",
        { parteId: "pin_1" },
        "http://local/api/propiedades/prop_1/titulares"
      ),
      ownerContext()
    );
    expect(assign.status).toBe(403);
    expect(mocks.assignParteToProperty).not.toHaveBeenCalled();

    const remove = await DELETE_OWNER(
      new Request("http://local/api/propiedades/prop_1/titulares/pin_1", { method: "DELETE" }),
      ownerContext()
    );
    expect(remove.status).toBe(403);
    expect(mocks.removeParteFromProperty).not.toHaveBeenCalled();
  });
});
