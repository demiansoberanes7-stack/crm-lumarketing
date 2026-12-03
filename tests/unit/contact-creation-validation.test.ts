import { describe, expect, it } from "vitest";
import { contactCreationBlockers, normalizeContactPhone } from "@/lib/contact-creation-validation";

describe("validación del alta manual de clientes", () => {
  const complete = {
    name: "Cliente de prueba",
    phone: "525512345678",
    medium: "llamada",
    mediumDetail: "",
    stageStatus: "ready" as const,
  };

  it("normaliza el teléfono con espacios y signos antes de guardarlo", () => {
    expect(normalizeContactPhone("52 462 134 9768")).toBe("524621349768");
    expect(normalizeContactPhone("+52 (462) 134-9768")).toBe("524621349768");
  });

  it("permite el alta cuando los datos requeridos están completos", () => {
    expect(contactCreationBlockers(complete)).toEqual([]);
  });

  it("explica que falta el nombre o el teléfono con código de país", () => {
    const blockers = contactCreationBlockers({ ...complete, name: "", phone: "5512345678" });
    expect(blockers).toContain("Captura el nombre en Datos básicos.");
    expect(blockers.some((message) => message.includes("código de país"))).toBe(true);
  });

  it("pide elegir la red social cuando ese es el medio seleccionado", () => {
    const blockers = contactCreationBlockers({ ...complete, medium: "red_social", mediumDetail: "" });
    expect(blockers).toContain("Elige con qué red social se contactó.");
  });

  it("indica cuándo faltan etapas abiertas o no se pudieron cargar", () => {
    expect(contactCreationBlockers({ ...complete, stageStatus: "empty" }))
      .toContain("Crea una etapa abierta en el Pipeline antes de registrar clientes.");
    expect(contactCreationBlockers({ ...complete, stageStatus: "failed" }))
      .toContain("No se pudieron cargar las etapas del Pipeline.");
  });
});
