import { describe, expect, it } from "vitest";
import {
  matchesHandoffIntent,
  matchesPipelineKeyword,
} from "@/server/ai/handoff";
import {
  interactiveReplyText,
  isSupportedMetaMessageType,
} from "@/server/inbox/webhook";
import { diagnosticMetadata } from "@/server/diagnostics/redact";

describe("B1: keywords de pipeline", () => {
  it("requiere palabra o frase completa y normaliza Unicode", () => {
    expect(matchesPipelineKeyword("Quiero COTIZACIÓN", "cotizacion → Cotizado")).toBe("Cotizado");
    expect(matchesPipelineKeyword("cotizaciones para mañana", "cotizacion → Cotizado")).toBeNull();
    expect(matchesPipelineKeyword("Necesito switch   de   red", "switch de red → Interesado")).toBe("Interesado");
    expect(matchesPipelineKeyword("micotizacion", "cotizacion → Cotizado")).toBeNull();
  });
});

describe("B2: respaldo de handoff", () => {
  const cases: Array<[string, boolean]> = [
    ["quiero hablar con un asesor", true],
    ["necesito hablar con una persona", true],
    ["¿me puedes pasar con un humano?", true],
    ["quisiera atención humana", true],
    ["comunícame con alguien", true],
    ["necesito contactar a un asesor", true],
    ["hablar con soporte humano", true],
    ["pásame con una persona", true],
    ["me gustaría que me atienda un asesor", true],
    ["¿puedo hablar con alguien del equipo?", true],
    ["quiero que me contacte un humano", true],
    ["requiero atención de una persona", true],
    ["ya hablé con un asesor y sigo esperando", false],
    ["ayer contacté a una persona", false],
    ["ya me atendió un humano", false],
    ["no quiero hablar con un asesor", false],
    ["no necesito atención humana", false],
    ["no me pases con nadie", false],
    ["somos cuatro personas", false],
    ["el asesor me cotizó ayer", false],
    ["hablamos con el equipo la semana pasada", false],
    ["una persona puede comprar esto", false],
    ["el contacto de la persona es este", false],
    ["gracias, ya me ayudó el humano", false],
  ];

  it.each(cases)("%s -> %s", (text, expected) => {
    expect(matchesHandoffIntent(text)).toBe(expected);
  });
});

describe("B3: respuestas interactivas de Meta", () => {
  it("conserva el tipo interactive y extrae el título de botón o fila", () => {
    expect(isSupportedMetaMessageType("interactive")).toBe(true);
    expect(interactiveReplyText({
      type: "interactive",
      interactive: { type: "button_reply", button_reply: { id: "b1", title: "Ver precios" } },
    })).toBe("Ver precios");
    expect(interactiveReplyText({
      type: "interactive",
      interactive: { type: "list_reply", list_reply: { id: "r1", title: "Sucursal centro" } },
    })).toBe("Sucursal centro");
  });

  it("mantiene diagnósticos de tipos desconocidos sin PII", () => {
    expect(isSupportedMetaMessageType("reaction")).toBe(false);
    const metadata = diagnosticMetadata({ event: "reaction", body: "Ana +52 555 123 4567" });
    expect(metadata).toEqual({ event: "reaction" });
    expect(JSON.stringify(metadata)).not.toContain("Ana");
    expect(JSON.stringify(metadata)).not.toContain("555");
  });
});
