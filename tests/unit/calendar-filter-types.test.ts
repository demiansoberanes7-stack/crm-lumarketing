import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIVITY_TYPES, CALENDAR_FILTER_TYPES } from "@/lib/agenda/activity-types";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const read = (...partes: string[]) => readFileSync(path.join(RAIZ, ...partes), "utf8");

describe("filtros visibles del calendario", () => {
  it("solo ofrece Tarea, Cita y Pago", () => {
    expect(CALENDAR_FILTER_TYPES.map((item) => item.id)).toEqual([
      "tarea",
      "cita",
      "pago_servicio",
    ]);
    expect(CALENDAR_FILTER_TYPES.map((item) => item.label)).toEqual([
      "Tarea",
      "Cita",
      "Pago",
    ]);
  });

  it("aplica los colores del filtro también a los eventos de la rejilla", () => {
    const colors = Object.fromEntries(ACTIVITY_TYPES.map((item) => [item.id, item.color]));
    expect(CALENDAR_FILTER_TYPES.map((item) => item.color)).toEqual([
      colors.tarea,
      colors.cita,
      colors.pago_servicio,
    ]);
    expect(colors).toMatchObject({ tarea: "#a855f7", cita: "#f472b6", pago_servicio: "#60a5fa" });
  });

  it("la rejilla usa esa lista corta y no la de alta completa", () => {
    const client = read("src", "components", "bookings", "bookings-client.tsx");
    expect(client).toContain("CALENDAR_FILTER_TYPES.map");
    expect(client).not.toContain("ACTIVITY_TYPES.map");
    expect(client).not.toContain(">Todas</button>");
    expect(client).toContain('current === item.id ? "all" : item.id');
    for (const eliminado of ["Alianza", "Deuda", "Capacitación", "Bloqueo"]) {
      expect(client).not.toContain(eliminado);
    }
  });

  it("el formulario de alta conserva todos los tipos", () => {
    const form = read("src", "components", "agenda", "agenda-form.tsx");
    expect(form).toContain("ACTIVITY_TYPES.map");
  });
});
