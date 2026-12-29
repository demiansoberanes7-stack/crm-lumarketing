import { recordEvent } from "@/server/notifications/events";

/** Terminar un proyecto es otro hecho que cerrar su venta: se anota aparte. */
export function projectFinished(organizationId: string, projectId: string): void {
  void recordEvent({ organizationId, type: "project.finished", subject: { type: "project", id: projectId } });
}
