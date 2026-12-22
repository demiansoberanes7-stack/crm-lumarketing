import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  deleteContact: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/server/contacts", () => ({
  deleteContact: mocks.deleteContact,
  getContactById: vi.fn(),
  getAccessibleContactStage: vi.fn(),
  serializeContact: vi.fn(),
  updateContact: vi.fn(),
}));
vi.mock("@/server/pipeline-inmobiliario/access", () => ({
  canAccessContact: vi.fn(),
  isAdminRole: (role?: string | null) => role === "owner" || role === "admin",
}));

import { DELETE } from "@/app/api/contacts/[id]/route";

function call() {
  return DELETE(
    new Request("http://local/api/contacts/contact_1", { method: "DELETE" }),
    { params: Promise.resolve({ id: "contact_1" }) }
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.deleteContact.mockResolvedValue({ ok: true });
});

describe("DELETE /api/contacts/[id]", () => {
  it("no permite a un asesor borrar el contacto físico", async () => {
    mocks.requireSession.mockResolvedValue({
      userId: "advisor_1",
      organizationId: "org_1",
      role: "advisor",
    });
    const response = await call();
    expect(response.status).toBe(403);
    expect(mocks.deleteContact).not.toHaveBeenCalled();
  });

  it("permite al dueño borrar el contacto y sus oportunidades", async () => {
    mocks.requireSession.mockResolvedValue({
      userId: "owner_1",
      organizationId: "org_1",
      role: "owner",
    });
    const response = await call();
    expect(response.status).toBe(200);
    expect(mocks.deleteContact).toHaveBeenCalledWith("org_1", "contact_1");
  });

  it("no inventa éxito cuando el contacto no existe", async () => {
    mocks.requireSession.mockResolvedValue({
      userId: "owner_1",
      organizationId: "org_1",
      role: "owner",
    });
    mocks.deleteContact.mockResolvedValue({ ok: false, code: "not_found", message: "No existe" });
    const response = await call();
    expect(response.status).toBe(404);
  });
});
