import { describe, expect, it } from "vitest";
import { detectMode, greetingFor } from "@/components/inicio/inicio-client";

describe("saludo del Asistente", () => {
  it("cambia a mediodía y a las siete de la tarde", () => {
    expect(greetingFor(0)).toBe("Buenos días");
    expect(greetingFor(11)).toBe("Buenos días");
    expect(greetingFor(12)).toBe("Buenas tardes");
    expect(greetingFor(14)).toBe("Buenas tardes");
    expect(greetingFor(18)).toBe("Buenas tardes");
    expect(greetingFor(19)).toBe("Buenas noches");
  });
});

describe("qué entiende el Asistente", () => {
  it("agregar una nota es un cambio sobre un cliente, no un alta", () => {
    for (const order of [
      "agrega nota a Juan Pérez: pidió informes",
      "Agrega una nota a Juan Pérez: pidió informes",
      "agrégale una nota a Juan: llamar el lunes",
      "agregar nota a Juan: llamar",
      "añade la nota a Juan: llamar",
      "crea una nota para Juan: llamar",
      "pon nota a Juan: llamar",
    ]) expect(detectMode(order), order).toBe("actuar");
  });

  it("dar de alta sigue siendo crear", () => {
    for (const order of [
      "agrega contacto Juan Pérez",
      "agrega una tarea: revisar la nota de Juan",
      "crear cliente Ana Notario",
      "nuevo prospecto Luis",
    ]) expect(detectMode(order), order).toBe("crear");
    expect(detectMode("¿qué dice la última nota de Juan?")).toBe("preguntar");
  });
});
