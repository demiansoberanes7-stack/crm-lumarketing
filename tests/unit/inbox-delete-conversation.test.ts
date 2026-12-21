import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const mocks = vi.hoisted(() => ({
  session: { userId: "user_1", organizationId: "org_1", role: "owner" },
  deleteConversation: vi.fn(),
  getConversation: vi.fn(),
  updateConversation: vi.fn(),
  publish: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    withAuth: (handler: (session: typeof mocks.session, ...args: unknown[]) => Promise<Response>) =>
      (...args: unknown[]) => handler(mocks.session, ...args),
  };
});
vi.mock("@/server/inbox/queries", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/inbox/queries")>(),
  deleteConversation: mocks.deleteConversation,
  getConversation: mocks.getConversation,
  updateConversation: mocks.updateConversation,
}));
vi.mock("@/server/events/bus", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/events/bus")>(),
  publish: mocks.publish,
}));

import { DELETE } from "@/app/api/conversations/[id]/route";

const context = { params: Promise.resolve({ id: "cv_1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.deleteConversation.mockResolvedValue(["cv_1"]);
});

describe("DELETE /api/conversations/[id]", () => {
  it("elimina el hilo autorizado y publica el evento de actualización de bandeja", async () => {
    const response = await DELETE(new Request("https://crm.test/api/conversations/cv_1", { method: "DELETE" }), context);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true, conversationIds: ["cv_1"] });
    expect(mocks.deleteConversation).toHaveBeenCalledWith("org_1", "cv_1", { userId: "user_1", admin: true });
    expect(mocks.publish).toHaveBeenCalledWith("org_1", {
      type: "conversation.deleted",
      data: { conversationIds: ["cv_1"] },
    });
  });

  it("devuelve 404 si el hilo no existe o el usuario no puede verlo", async () => {
    mocks.deleteConversation.mockResolvedValue(null);

    const response = await DELETE(new Request("https://crm.test/api/conversations/cv_1", { method: "DELETE" }), context);

    expect(response.status).toBe(404);
    expect(mocks.publish).not.toHaveBeenCalled();
  });
});

it("expone el borrado explícito de conversaciones desde el encabezado de la bandeja", () => {
  const inbox = readFileSync(new URL("../../src/components/inbox/inbox-client.tsx", import.meta.url), "utf8");
  expect(inbox).toContain('aria-label="Eliminar conversación"');
  expect(inbox).toContain('method: "DELETE"');
  expect(inbox).toContain("El cliente seguirá en Clientes");
});
