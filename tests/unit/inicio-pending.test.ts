import { describe, expect, it } from "vitest";
import { dayLabel, daysUntil, taskGroup } from "@/lib/inicio-pending";

// Las 23:30 de aquí ya son mañana en UTC: la fecha límite sigue siendo un día de pared.
const night = new Date(2026, 11, 26, 23, 30);
const due = (day: string) => `2026-12-${day}T12:00:00.000Z`;

describe("pendientes por día", () => {
  it("cuenta días de calendario, no horas", () => {
    expect([due("25"), due("26"), due("27"), due("30")].map((value) => dayLabel(daysUntil(value, night)))).toEqual(["ayer", "hoy", "mañana", "en 4 días"]);
  });

  it("agrupa las tareas como se trabajan", () => {
    const group = (estado: string, dueDate: string | null, archivedAt: string | null = null) => taskGroup({ estado, dueDate, archivedAt }, night);
    expect(group("pendiente", due("20"))).toBe("atrasadas");
    expect(group("no_empezado", due("26"))).toBe("hoy");
    expect(group("pendiente", null)).toBe("despues");
    expect(group("terminado", due("20"))).toBe("terminadas");
    expect(group("terminado", due("20"), due("21"))).toBe("archivadas");
  });
});
