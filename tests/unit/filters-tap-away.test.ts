import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Pantallas con filtros: todas vuelven a mostrar todo al tocar un lugar vacío. */
const SCREENS = [
  "dashboard/charts", "dashboard/dashboard-client", "inbox/conversation-list", "email/email-chat-client", "pipeline/pipeline-client", "pipeline/pipeline-mobile",
  "bookings/bookings-client", "projects/project-task-board", "notifications/notifications-page", "notifications/notification-settings",
  "audit/activity-client", "settings/diagnostics-client", "modulo-insumos/modulo-insumos-client",
];
const read = (path: string) => readFileSync(`src/components/${path}.tsx`, "utf8");

describe("quitar un filtro tocando fuera", () => {
  it.each(SCREENS)("%s", (path) => expect(read(path)).toContain("useTapAway("));

  it("leer o contestar un chat no quita el filtro de la lista", () => {
    expect(read("inbox/inbox-client").match(/data-keep-filters/g)).toHaveLength(2);
    expect(read("email/email-chat-client")).toContain("data-keep-filters");
  });
});
