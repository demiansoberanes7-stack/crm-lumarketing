import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class UnauthorizedError extends Error {}
  return {
    UnauthorizedError,
    requireSession: vi.fn(),
    getProperty: vi.fn(),
    canEditProperty: vi.fn(),
    listPropertyPhotos: vi.fn(),
    addPropertyPhoto: vi.fn(),
    getPropertyPhotoPropertyId: vi.fn(),
    readPropertyPhoto: vi.fn(),
    deletePropertyPhoto: vi.fn(),
  };
});

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: mocks.UnauthorizedError,
}));
vi.mock("@/server/propiedades/service", () => ({
  getProperty: mocks.getProperty,
  canEditProperty: mocks.canEditProperty,
  listPropertyPhotos: mocks.listPropertyPhotos,
  addPropertyPhoto: mocks.addPropertyPhoto,
  getPropertyPhotoPropertyId: mocks.getPropertyPhotoPropertyId,
  readPropertyPhoto: mocks.readPropertyPhoto,
  deletePropertyPhoto: mocks.deletePropertyPhoto,
}));

import { GET, POST } from "@/app/api/propiedades/[id]/fotos/route";
import { DELETE } from "@/app/api/fotos/[photoId]/route";
import { GET as GET_CONTENT } from "@/app/api/fotos/[photoId]/contenido/route";

const propertyContext = (id = "prop_1") => ({ params: Promise.resolve({ id }) }) as never;
const photoContext = (photoId = "pph_1") => ({ params: Promise.resolve({ photoId }) }) as never;
const png = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
  0, 0, 0, 4, 0, 0, 0, 4,
]);

function useSession(role = "owner") {
  mocks.requireSession.mockResolvedValue({
    userId: "user_1",
    organizationId: "org_session",
    role,
  });
}

function uploadRequest(file: File) {
  const form = new FormData();
  form.append("file", file);
  form.append("altText", " fachada principal ");
  return new Request("http://local/api/propiedades/prop_1/fotos", { method: "POST", body: form });
}

beforeEach(() => {
  vi.clearAllMocks();
  useSession();
  mocks.getProperty.mockResolvedValue({ id: "prop_1" });
  mocks.canEditProperty.mockResolvedValue(true);
  mocks.listPropertyPhotos.mockResolvedValue([{ id: "pph_1", url: "/api/fotos/pph_1/contenido" }]);
  mocks.addPropertyPhoto.mockResolvedValue({ ok: true, photo: { id: "pph_new" } });
  mocks.getPropertyPhotoPropertyId.mockResolvedValue("prop_1");
  mocks.readPropertyPhoto.mockResolvedValue({
    ok: true,
    propertyId: "prop_1",
    bytes: png,
    mimeType: "image/png",
  });
  mocks.deletePropertyPhoto.mockResolvedValue(true);
});

describe("fotos privadas de propiedad", () => {
  it("lista fotos solo después de validar acceso actual al inmueble", async () => {
    const response = await GET(new Request("http://local/api/propiedades/prop_1/fotos"), propertyContext());
    expect(response.status).toBe(200);
    expect(mocks.getProperty).toHaveBeenCalledWith("org_session", {
      userId: "user_1",
      organizationId: "org_session",
      role: "owner",
    }, "prop_1");
    expect(mocks.listPropertyPhotos).toHaveBeenCalledWith("org_session", "prop_1");
  });

  it("sube multipart PNG con actor/tenant de sesión y URL privada", async () => {
    const response = await POST(
      uploadRequest(new File([png], "fachada.png", { type: "image/png" })),
      propertyContext()
    );
    expect(response.status).toBe(201);
    expect(mocks.addPropertyPhoto).toHaveBeenCalledWith({
      organizationId: "org_session",
      propertyId: "prop_1",
      userId: "user_1",
      bytes: png,
      altText: " fachada principal ",
    });
  });

  it("asesor no asignado no puede subir ni recibir bytes", async () => {
    useSession("member");
    mocks.canEditProperty.mockResolvedValue(false);
    const upload = await POST(
      uploadRequest(new File([png], "fachada.png", { type: "image/png" })),
      propertyContext()
    );
    expect(upload.status).toBe(404);
    expect(mocks.addPropertyPhoto).not.toHaveBeenCalled();

    mocks.getProperty.mockResolvedValue(null);
    const content = await GET_CONTENT(
      new Request("http://local/api/fotos/pph_1/contenido"),
      photoContext()
    );
    expect(content.status).toBe(404);
    expect(mocks.readPropertyPhoto).not.toHaveBeenCalled();
  });

  it("content route devuelve imagen con cache privado y nosniff", async () => {
    const response = await GET_CONTENT(
      new Request("http://local/api/fotos/pph_1/contenido"),
      photoContext()
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-type")).toBe("image/png");
  });

  it("DELETE comprueba permiso de edición antes de retirar metadata/archivo", async () => {
    const response = await DELETE(
      new Request("http://local/api/fotos/pph_1", { method: "DELETE" }),
      photoContext()
    );
    expect(response.status).toBe(200);
    expect(mocks.deletePropertyPhoto).toHaveBeenCalledWith("org_session", "pph_1");
  });
});
