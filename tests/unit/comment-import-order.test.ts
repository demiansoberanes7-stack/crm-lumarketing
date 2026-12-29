import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { ingestZernioCommentWebhook } from "@/server/comments/sync";

/** La importación llega en cualquier orden: un comentario viejo no retrocede la fecha del hilo. */
const mocks = vi.hoisted(() => ({ sets: [] as Record<string, unknown>[] }));

vi.mock("@/lib/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/db")>(),
  getDb: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
    insert: () => ({ values: () => Object.assign(Promise.resolve(), { onConflictDoNothing: () => ({ returning: async () => [{ id: "msg_1" }] }) }) }),
    update: () => ({ set: (values: Record<string, unknown>) => { mocks.sets.push(values); return { where: async () => undefined }; } }),
  }),
}));
vi.mock("@/server/inbox/identity", () => ({ getOrCreateContactByIdentity: async () => ({ contact: { id: "ct_1" } }) }));
vi.mock("@/server/inbox/ingest", () => ({ getOrCreateConversation: async () => ({ id: "cv_1", aiEnabled: false, unreadCount: 4 }) }));
vi.mock("@/server/events/bus", () => ({ publish: vi.fn() }));
vi.mock("@/server/notifications/events", () => ({ notifySoon: vi.fn() }));

const render = (value: unknown) => new PgDialect().sqlToQuery(value as never);

describe("importar comentarios", () => {
  beforeEach(() => { mocks.sets.length = 0; });

  it("conserva la fecha más reciente y suma el sin leer en la base", async () => {
    await ingestZernioCommentWebhook("org_1", {
      event: "comment.received",
      comment: { id: "c1", platform: "instagram", platformPostId: "p1", text: "Hola", createdAt: "2023-09-13T01:07:36.000Z", author: { id: "a1", name: "Ana" } },
    });
    const [set] = mocks.sets;
    expect(mocks.sets).toHaveLength(1);
    for (const field of ["lastInboundAt", "lastMessageAt"]) {
      const query = render(set?.[field]);
      expect(query.sql).toMatch(/^greatest\(coalesce\(/);
      // Texto y no Date: el controlador no codifica una fecha suelta dentro de `sql`.
      expect(query.params).toEqual(["2023-09-13T01:07:36.000Z", "2023-09-13T01:07:36.000Z"]);
    }
    expect(render(set?.unreadCount).sql).toContain('"unread_count" + 1');
  });
});
