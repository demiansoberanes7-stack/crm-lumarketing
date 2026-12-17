import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findContactById: vi.fn() }));

vi.mock("@/modules/contacts/infrastructure/contact-read-repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/contacts/infrastructure/contact-read-repository")>()),
  findContactById: mocks.findContactById,
}));

import { getContactForActor } from "@/modules/contacts/public";
import { resolveBusinessContext } from "@/lib/tenant/context";

const ctxFor = (role: string, userId = "user_1", organizationId = "org_1") =>
  resolveBusinessContext({
    session: { userId, organizationId, role },
    membership: { organizationId, role },
  });

const contact = (over: Record<string, unknown> = {}) => ({
  id: "contact_1",
  organizationId: "org_1",
  assignedUserId: "user_1",
  createdBy: "user_1",
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findContactById.mockResolvedValue(contact());
});

describe("lectura de contactos con contexto empresarial", () => {
  it("owner accede a cualquier contacto de su empresa usando el tenant del contexto", async () => {
    mocks.findContactById.mockResolvedValue(contact({ assignedUserId: "user_2" }));
    const result = await getContactForActor(ctxFor("owner"), "contact_1");

    expect(result?.id).toBe("contact_1");
    expect(mocks.findContactById).toHaveBeenCalledWith("org_1", "contact_1");
  });

  it("member accede a su contacto asignado", async () => {
    const result = await getContactForActor(ctxFor("member"), "contact_1");
    expect(result?.id).toBe("contact_1");
  });

  it("member no accede al contacto de otro asesor", async () => {
    mocks.findContactById.mockResolvedValue(contact({ assignedUserId: "user_2" }));
    await expect(getContactForActor(ctxFor("member"), "contact_1")).resolves.toBeNull();
  });

  it("un contacto de otra empresa se rechaza aunque el rol sea owner", async () => {
    mocks.findContactById.mockResolvedValue(contact({ organizationId: "org_2" }));
    await expect(getContactForActor(ctxFor("owner"), "contact_1")).resolves.toBeNull();
  });

  it("si el repositorio no encuentra el contacto devuelve null", async () => {
    mocks.findContactById.mockResolvedValue(null);
    await expect(getContactForActor(ctxFor("owner"), "contact_1")).resolves.toBeNull();
  });
});
