import { describe, expect, it } from "vitest";
import { greetingFor } from "@/components/inicio/inicio-client";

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
