import { describe, expect, it } from "vitest";
import { inboxQuery, isWithinLoaded, mergeConversations, sortKeyOf } from "@/lib/inbox-page";
import type { ConversationDto } from "@/lib/types";
import { conversationSortKey, parseConversationCursor } from "@/server/inbox/queries";

const chat = (id: string, minute: number, unreadCount = 0) =>
  ({ id, unreadCount, sortKey: `2026-12-25T10:${String(minute).padStart(2, "0")}:00.000Z|${id}` }) as ConversationDto;

describe("Bandeja por páginas", () => {
  it("une páginas sin duplicar, gana lo nuevo y mantiene el orden", () => {
    const before = [chat("a", 30), chat("b", 20), chat("c", 10)];
    const after = mergeConversations(before, [chat("c", 40, 1)], ["b"]);
    expect(after.map((c) => c.id)).toEqual(["c", "a"]);
    expect(after[0]?.unreadCount).toBe(1);
  });

  it("no muestra un chat viejo que aún no toca según el cursor", () => {
    const cursor = sortKeyOf(chat("b", 20));
    expect([chat("a", 30), chat("b", 20), chat("z", 5)].map((c) => isWithinLoaded(c, cursor))).toEqual([true, true, false]);
    expect(isWithinLoaded(chat("z", 5), null)).toBe(true);
  });

  it("solo manda los filtros elegidos", () => {
    const none = { q: "  ", filter: "all", channel: "all", stage: "all", advisor: "all" } as const;
    expect(String(inboxQuery(none, ["whatsapp"]))).toBe("channels=whatsapp");
    expect(inboxQuery({ ...none, q: " José ", filter: "unread" }, []).get("q")).toBe("José");
  });

  it("el cursor va y vuelve, y uno roto se rechaza", () => {
    const at = new Date("2026-12-25T10:00:00.123Z");
    expect(parseConversationCursor(conversationSortKey(at, "cv_1"))).toEqual({ at, id: "cv_1" });
    for (const bad of ["", "|cv_1", "ayer|cv_1", "2026-12-25T10:00:00.123Z|"]) expect(parseConversationCursor(bad)).toBeNull();
  });
});
