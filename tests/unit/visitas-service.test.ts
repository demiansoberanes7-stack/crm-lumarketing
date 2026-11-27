import { describe, expect, it } from "vitest";
import { VISITA_KINDS, VISITA_STATUSES } from "@/server/visitas/service";

describe("visitas inmobiliarias", () => {
  it("expone los 4 tipos de visita y los 10 estatus requeridos", () => {
    expect(VISITA_KINDS).toEqual([
      "visita",
      "segunda_visita",
      "recorrido_virtual",
      "casa_abierta",
    ]);

    expect(VISITA_STATUSES).toHaveLength(10);
    expect(VISITA_STATUSES).toContain("pendiente");
    expect(VISITA_STATUSES).toContain("aprobada");
    expect(VISITA_STATUSES).toContain("retrasada");
    expect(VISITA_STATUSES).toContain("completada");
    expect(VISITA_STATUSES).toContain("no_se_presento");
  });
});
