import { describe, expect, it } from "vitest";
import { copilotPlanSchema, wantsData } from "@/lib/copilot-query";

describe("consultas exactas del Copiloto", () => {
  it("descarta lo que no está en la lista y conserva lo demás", () => {
    const plan = copilotPlanSchema.parse({ consultas: [{ de: "contraseñas" }, { de: "pagos", desde: "2026-02-31", hasta: "2026-03-31" }, { de: "gastos; drop table" }] });
    expect(plan).toEqual([expect.objectContaining({ de: "pagos", desde: null, hasta: "2026-03-31" })]);
  });
  it("limita cuántas consultas corren", () => {
    expect(copilotPlanSchema.parse({ consultas: Array(12).fill({ de: "citas" }) })).toHaveLength(4);
    expect(copilotPlanSchema.parse({ consultas: "no" })).toEqual([]);
  });
  it("un saludo no gasta una llamada", () => {
    expect(wantsData("hola, buenas")).toBe(false);
    expect(wantsData("¿Cuánto cobré en marzo?")).toBe(true);
  });
});
