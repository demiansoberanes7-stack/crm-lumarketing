import { describe, expect, it } from "vitest";
import { activityDetailForQuote, activityDetailForStage, activityTitleForQuote } from "@/server/dashboard/ops";

describe("actividad reciente del dashboard", () => {
  it("identifica al cliente y número de la cotización", () => {
    expect(activityTitleForQuote("created")).toBe("Cotización creada");
    expect(activityDetailForQuote("COT-104", "María López")).toBe("Cotización COT-104 · Para: María López");
  });

  it("identifica el prospecto y etapa anterior al mover una oportunidad", () => {
    expect(activityDetailForStage("Nuevo", "Juan Pérez")).toBe("De: Nuevo · Prospecto: Juan Pérez");
  });

  it("conserva detalles útiles cuando falta un contacto vinculado", () => {
    expect(activityDetailForQuote(null, null)).toBe("Cliente sin contacto vinculado");
    expect(activityDetailForStage(null, null)).toBe("Prospecto sin nombre");
  });
});
