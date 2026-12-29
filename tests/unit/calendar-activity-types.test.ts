import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACTIVITY_TYPES } from "@/lib/agenda/activity-types";

const read = (file: string) => readFileSync(`src/components/${file}`, "utf8");

describe("tipos de actividad del calendario", () => {
  it("cada evento conserva su color en la rejilla", () => {
    const colors = Object.fromEntries(ACTIVITY_TYPES.map((item) => [item.id, item.color]));
    expect(colors).toMatchObject({ tarea: "#a855f7", cita: "#f472b6", pago_servicio: "#60a5fa" });
  });

  it("la pantalla no enseña filtros de colores ni «Opciones»", () => {
    const client = read("bookings/bookings-client.tsx");
    expect(client).not.toMatch(/data-phone-extra|phoneExtras|Filtrar por tipo/);
  });

  it("el formulario de alta conserva todos los tipos y cada pregunta es una parada", () => {
    const form = read("agenda/agenda-form.tsx");
    expect(form).toContain("ACTIVITY_TYPES.map");
    expect(form.match(/data-choice-next/g)).toHaveLength(4);
  });
});
