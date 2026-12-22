import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class UnauthorizedError extends Error {}
  return {
    UnauthorizedError,
    requireSession: vi.fn(),
    listProperties: vi.fn(),
    createProperty: vi.fn(),
    createPropertyListing: vi.fn(),
    getProperty: vi.fn(),
    patchProperty: vi.fn(),
    patchPropertyListing: vi.fn(),
    transitionPropertyListing: vi.fn(),
    assignPropertyToAdvisor: vi.fn(),
    endPropertyAssignment: vi.fn(),
    listPropertyAssignments: vi.fn(),
    canEditProperty: vi.fn(),
  };
});

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: mocks.UnauthorizedError,
}));
vi.mock("@/server/propiedades/service", () => ({
  listProperties: mocks.listProperties,
  createProperty: mocks.createProperty,
  createPropertyListing: mocks.createPropertyListing,
  getProperty: mocks.getProperty,
  patchProperty: mocks.patchProperty,
  patchPropertyListing: mocks.patchPropertyListing,
  transitionPropertyListing: mocks.transitionPropertyListing,
  assignPropertyToAdvisor: mocks.assignPropertyToAdvisor,
  endPropertyAssignment: mocks.endPropertyAssignment,
  listPropertyAssignments: mocks.listPropertyAssignments,
  canEditProperty: mocks.canEditProperty,
}));

import { GET, POST } from "@/app/api/propiedades/route";
import { GET as GET_ONE, PATCH } from "@/app/api/propiedades/[id]/route";
import { POST as POST_LISTING } from "@/app/api/propiedades/[id]/publicaciones/route";
import { PATCH as PATCH_STATUS } from "@/app/api/publicaciones/[id]/estado/route";
import { PATCH as PATCH_LISTING } from "@/app/api/publicaciones/[id]/route";
import {
  GET as GET_ASSIGNMENTS,
  POST as POST_ASSIGNMENT,
} from "@/app/api/propiedades/[id]/asignaciones/route";
import { DELETE as DELETE_ASSIGNMENT } from "@/app/api/propiedades/[id]/asignaciones/[userId]/route";

const context = (id = "prop_1") => ({ params: Promise.resolve({ id }) }) as never;
const request = (url = "http://local/api/propiedades") => new Request(url);
const json = (method: string, body: unknown, url = "http://local/api/propiedades") =>
  new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const payload = {
  property: {
    code: "LUM-001",
    type: "casa",
    address: "Av. Revolución 100",
    city: "Tijuana",
    neighborhood: "Centro",
  },
  listing: { operation: "venta", priceCents: 450_500_000, currency: "MXN" },
};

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
  mocks.listProperties.mockResolvedValue([]);
  mocks.createProperty.mockResolvedValue("prop_new");
  mocks.createPropertyListing.mockResolvedValue({ ok: true, id: "pub_new" });
  mocks.getProperty.mockResolvedValue(null);
  mocks.patchProperty.mockResolvedValue(true);
  mocks.patchPropertyListing.mockResolvedValue({ ok: true });
  mocks.transitionPropertyListing.mockResolvedValue({ ok: true });
  mocks.assignPropertyToAdvisor.mockResolvedValue({ ok: true, id: "pasg_1", created: true });
  mocks.endPropertyAssignment.mockResolvedValue(true);
  mocks.listPropertyAssignments.mockResolvedValue([]);
  mocks.canEditProperty.mockResolvedValue(true);
});

describe("GET /api/propiedades", () => {
  it("toma tenant y usuario de sesión y valida filtros", async () => {
    const res = await GET(request("http://local/api/propiedades?operacion=renta&limit=25"));
    expect(res.status).toBe(200);
    expect(mocks.listProperties).toHaveBeenCalledWith("org_session", {
      userId: "user_1",
      organizationId: "org_session",
      role: "owner",
    }, {
      limit: 25,
      offset: 0,
      operation: "renta",
      status: undefined,
      type: undefined,
      city: undefined,
    });
  });

  it("no admite filtros inventados", async () => {
    const res = await GET(request("http://local/api/propiedades?operacion=remate"));
    expect(res.status).toBe(422);
    expect(mocks.listProperties).not.toHaveBeenCalled();
  });
});

describe("POST /api/propiedades", () => {
  it("asesor no puede crear y no toca el servicio", async () => {
    useSession("member");
    const res = await POST(json("POST", payload));
    expect(res.status).toBe(403);
    expect(mocks.createProperty).not.toHaveBeenCalled();
  });

  it("crea con el tenant/actor de sesión y no lee esos datos del body", async () => {
    const res = await POST(json("POST", payload));
    expect(res.status).toBe(201);
    expect(mocks.createProperty).toHaveBeenCalledWith("org_session", "user_1", payload);

    const forged = await POST(
      json("POST", { ...payload, organizationId: "org_ajena", userId: "user_ajeno" })
    );
    expect(forged.status).toBe(422);
    expect(mocks.createProperty).toHaveBeenCalledTimes(1);
  });

  it("mapea clave duplicada a conflicto", async () => {
    mocks.createProperty.mockRejectedValue({ code: "23505" });
    const res = await POST(json("POST", payload));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("property_code_conflict");
  });
});

describe("POST /api/propiedades/:id/publicaciones", () => {
  it("agrega una operación distinta al mismo inmueble dentro del tenant", async () => {
    const listing = { operation: "renta", priceCents: 2_500_000, currency: "MXN" };
    const res = await POST_LISTING(
      json("POST", listing, "http://local/api/propiedades/prop_1/publicaciones"),
      context("prop_1")
    );
    expect(res.status).toBe(201);
    expect(mocks.createPropertyListing).toHaveBeenCalledWith("org_session", "prop_1", listing);
  });

  it("asesor no puede crear publicación", async () => {
    useSession("member");
    const res = await POST_LISTING(
      json(
        "POST",
        { operation: "renta", priceCents: 2_500_000, currency: "MXN" },
        "http://local/api/propiedades/prop_1/publicaciones"
      ),
      context("prop_1")
    );
    expect(res.status).toBe(403);
    expect(mocks.createPropertyListing).not.toHaveBeenCalled();
  });

  it("mapea una operación abierta duplicada a conflicto", async () => {
    mocks.createPropertyListing.mockResolvedValueOnce({
      ok: false,
      code: "duplicate_open_listing",
    });
    const res = await POST_LISTING(
      json(
        "POST",
        { operation: "venta", priceCents: 100_000, currency: "MXN" },
        "http://local/api/propiedades/prop_1/publicaciones"
      ),
      context("prop_1")
    );
    expect(res.status).toBe(409);
  });
});

describe("/api/propiedades/:id", () => {
  it("oculta una propiedad ausente o de otro tenant con el mismo 404", async () => {
    const res = await GET_ONE(request("http://local/api/propiedades/prop_ajena"), context("prop_ajena"));
    expect(res.status).toBe(404);
    expect(mocks.getProperty).toHaveBeenCalledWith("org_session", {
      userId: "user_1",
      organizationId: "org_session",
      role: "owner",
    }, "prop_ajena");
  });

  it("PATCH no puede cambiar estado ni precio de publicación", async () => {
    const res = await PATCH(
      json("PATCH", { property: { city: "Rosarito" } }, "http://local/api/propiedades/prop_1"),
      context()
    );
    expect(res.status).toBe(200);
    expect(mocks.patchProperty).toHaveBeenCalledWith("org_session", "prop_1", {
      city: "Rosarito",
    });

    const invalid = await PATCH(
      json("PATCH", { property: { status: "activa" } }, "http://local/api/propiedades/prop_1"),
      context()
    );
    expect(invalid.status).toBe(422);
  });

  it("PATCH permite a un asesor asignado editar campos físicos", async () => {
    useSession("member");
    mocks.canEditProperty.mockResolvedValue(true);
    const res = await PATCH(
      json("PATCH", { property: { city: "Rosarito" } }, "http://local/api/propiedades/prop_1"),
      context()
    );
    expect(res.status).toBe(200);
    expect(mocks.canEditProperty).toHaveBeenCalledWith("org_session", {
      userId: "user_1",
      organizationId: "org_session",
      role: "member",
    }, "prop_1");
  });

  it("PATCH oculta del asesor una propiedad no asignada", async () => {
    useSession("member");
    mocks.canEditProperty.mockResolvedValue(false);
    const res = await PATCH(
      json("PATCH", { property: { city: "Rosarito" } }, "http://local/api/propiedades/prop_1"),
      context()
    );
    expect(res.status).toBe(404);
    expect(mocks.patchProperty).not.toHaveBeenCalled();
  });
});

describe("asignaciones de propiedad", () => {
  it("GET devuelve historial bajo el tenant de sesión", async () => {
    mocks.listPropertyAssignments.mockResolvedValue([{ id: "pasg_1", userId: "user_advisor" }]);
    const res = await GET_ASSIGNMENTS(request(), context("prop_1"));
    expect(res.status).toBe(200);
    expect(mocks.listPropertyAssignments).toHaveBeenCalledWith("org_session", "prop_1");
  });

  it("POST asigna un miembro de la misma organización e idempotentemente responde existente", async () => {
    const req = json("POST", { userId: "user_advisor" });
    const first = await POST_ASSIGNMENT(req, context("prop_1"));
    expect(first.status).toBe(201);
    expect(mocks.assignPropertyToAdvisor).toHaveBeenCalledWith({
      organizationId: "org_session",
      propertyId: "prop_1",
      advisorUserId: "user_advisor",
      assignedByUserId: "user_1",
    });

    mocks.assignPropertyToAdvisor.mockResolvedValueOnce({
      ok: true,
      id: "pasg_1",
      created: false,
    });
    const repeat = await POST_ASSIGNMENT(json("POST", { userId: "user_advisor" }), context("prop_1"));
    expect(repeat.status).toBe(200);
  });

  it("DELETE cierra la asignación con actor y motivo", async () => {
    const req = new Request("http://local/api/propiedades/prop_1/asignaciones/user_advisor?reason=Cambio+de+zona", {
      method: "DELETE",
    });
    const res = await DELETE_ASSIGNMENT(req, {
      params: Promise.resolve({ id: "prop_1", userId: "user_advisor" }),
    } as never);
    expect(res.status).toBe(200);
    expect(mocks.endPropertyAssignment).toHaveBeenCalledWith({
      organizationId: "org_session",
      propertyId: "prop_1",
      advisorUserId: "user_advisor",
      endedByUserId: "user_1",
      reason: "Cambio de zona",
    });
  });
});

describe("PATCH /api/publicaciones/:id", () => {
  const body = {
    priceCents: 455_000_000,
    currency: "MXN",
    expectedPriceCents: 450_500_000,
    expectedCurrency: "MXN",
  };

  it("edita precio y moneda con control de concurrencia y tenant de sesión", async () => {
    const res = await PATCH_LISTING(
      json("PATCH", body, "http://local/api/publicaciones/pub_1"),
      context("pub_1"),
    );
    expect(res.status).toBe(200);
    expect(mocks.patchPropertyListing).toHaveBeenCalledWith("org_session", "pub_1", body);
  });

  it("rechaza al asesor incluso si puede editar la propiedad física", async () => {
    useSession("member");
    const res = await PATCH_LISTING(
      json("PATCH", body, "http://local/api/publicaciones/pub_1"),
      context("pub_1"),
    );
    expect(res.status).toBe(403);
    expect(mocks.patchPropertyListing).not.toHaveBeenCalled();
  });

  it("rechaza una edición sin el estado esperado", async () => {
    const res = await PATCH_LISTING(
      json("PATCH", { priceCents: 1, currency: "USD" }, "http://local/api/publicaciones/pub_1"),
      context("pub_1"),
    );
    expect(res.status).toBe(422);
    expect(mocks.patchPropertyListing).not.toHaveBeenCalled();
  });

  it("distingue una publicación ausente de una edición obsoleta", async () => {
    mocks.patchPropertyListing.mockResolvedValueOnce({ ok: false, code: "not_found" });
    const missing = await PATCH_LISTING(
      json("PATCH", body, "http://local/api/publicaciones/pub_ajena"),
      context("pub_ajena"),
    );
    expect(missing.status).toBe(404);

    mocks.patchPropertyListing.mockResolvedValueOnce({ ok: false, code: "stale_listing" });
    const stale = await PATCH_LISTING(
      json("PATCH", body, "http://local/api/publicaciones/pub_1"),
      context("pub_1"),
    );
    expect(stale.status).toBe(409);
    expect((await stale.json()).error.code).toBe("state_conflict");
  });
});

describe("PATCH /api/publicaciones/:id/estado", () => {
  const transition = {
    expectedStatus: "borrador",
    status: "activa",
    reason: null,
  };

  it("autoriza por rol de servidor y pasa actor/tenant de la sesión", async () => {
    const res = await PATCH_STATUS(
      json("PATCH", transition, "http://local/api/publicaciones/pub_1/estado"),
      context("pub_1")
    );
    expect(res.status).toBe(200);
    expect(mocks.transitionPropertyListing).toHaveBeenCalledWith({
      organizationId: "org_session",
      actorUserId: "user_1",
      listingId: "pub_1",
      expectedStatus: "borrador",
      nextStatus: "activa",
      reason: null,
    });
  });

  it("deniega al asesor y no llama al servicio de transición", async () => {
    useSession("member");
    const res = await PATCH_STATUS(
      json("PATCH", transition, "http://local/api/publicaciones/pub_1/estado"),
      context("pub_1")
    );
    expect(res.status).toBe(403);
    expect(mocks.transitionPropertyListing).not.toHaveBeenCalled();
  });

  it("mapea estado obsoleto, contrato faltante y publicación ajena", async () => {
    mocks.transitionPropertyListing.mockResolvedValueOnce({ ok: false, code: "stale_status" });
    const stale = await PATCH_STATUS(
      json("PATCH", transition, "http://local/api/publicaciones/pub_1/estado"),
      context("pub_1")
    );
    expect(stale.status).toBe(409);

    mocks.transitionPropertyListing.mockResolvedValueOnce({ ok: false, code: "contract_required" });
    const needsContract = await PATCH_STATUS(
      json(
        "PATCH",
        { expectedStatus: "activa", status: "rentada" },
        "http://local/api/publicaciones/pub_1/estado"
      ),
      context("pub_1")
    );
    expect(needsContract.status).toBe(409);

    mocks.transitionPropertyListing.mockResolvedValueOnce({ ok: false, code: "not_found" });
    const missing = await PATCH_STATUS(
      json("PATCH", transition, "http://local/api/publicaciones/pub_ajena/estado"),
      context("pub_ajena")
    );
    expect(missing.status).toBe(404);
  });
});
