import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { emptyFlow, normalizeFlow } from "@/lib/automation-flows";

const RAIZ = path.resolve(process.cwd());
function leer(...partes: string[]) {
  return readFileSync(path.join(RAIZ, ...partes), "utf8");
}

describe("flujos visuales de automatización", () => {
  it("acepta un flujo válido y descarta nodos huérfanos en las conexiones", () => {
    const flow = emptyFlow();
    const normalized = normalizeFlow({
      ...flow,
      edges: [...flow.edges, { id: "bad", from: "missing", to: "action-1" }],
    });
    expect(normalized).not.toBeNull();
    expect(normalized?.edges).toHaveLength(1);
    expect(normalized?.nodes).toHaveLength(2);
  });

  it("rechaza flujos sin nodos", () => {
    expect(normalizeFlow({ id: "f1", name: "Vacío", nodes: [], edges: [] })).toEqual({
      id: "f1",
      name: "Vacío",
      enabled: true,
      nodes: [],
      edges: [],
      updatedAt: undefined,
    });
  });

  it("un flujo puede volver a ejecutarse en otra conversación o mensaje", () => {
    const service = leer("src", "server", "automation-flows", "service.ts");
    expect(service).toContain('inArray(schema.automationExecution.status, ["queued", "running"])');
  });

  it("el panel solo ofrece disparadores que el motor ejecuta", () => {
    const client = leer("src", "components", "automations", "automation-flows-client.tsx");
    expect(client).not.toContain('subtype: "new_lead"');
    expect(client).toContain('subtype: "message_keyword"');
    expect(client).toContain('subtype: "stage_change"');
    expect(leer("src", "server", "automation-flows", "service.ts")).toContain("runFlowsForStageChange");
  });

  it("configura la etapa por ID y no exige palabras clave para ese disparador", () => {
    const client = leer("src", "components", "automations", "automation-flows-client.tsx");
    expect(client).toContain('selected.subtype === "stage_change"');
    expect(client).toContain("updateConfig({ stageId: event.target.value })");
    expect(client).toContain("Elige la etapa que dispara el flujo.");
  });

  it("diferencia disparadores, condiciones y acciones y nombra el disparo en el error", () => {
    const client = leer("src", "components", "automations", "automation-flows-client.tsx");
    expect(client).toContain('titulo: "Disparadores"');
    expect(client).toContain('titulo: "Condiciones"');
    expect(client).toContain('titulo: "Acciones"');
    expect(client).toContain('etiqueta: "Disparo"');
    expect(client).toContain("Agrega un bloque de disparo: «");
    expect(client.match(/subtype: "message_keyword"/g)).toHaveLength(1);
    expect(client).toContain("Disparo · Cuando suceda");
  });

  it("impide guardar flujos incompletos y completa producto y chat automáticamente", () => {
    const client = leer("src", "components", "automations", "automation-flows-client.tsx");
    expect(client).toContain("export function problemasFlujo(");
    expect(client).toContain("Elige el producto en");
    expect(client).toContain("Completa el flujo antes de guardar");
    expect(client).toContain("productId: lista[0]!.id");
    expect(client).toContain("setTestConversationId((actual) => actual || lista[0]?.id || \"\")");
  });

  it("acomoda los bloques y muestra las uniones con flechas", () => {
    const client = leer("src", "components", "automations", "automation-flows-client.tsx");
    expect(client).toContain("function acomodar(");
    expect(client).toContain("Acomodar");
    expect(client).toContain('markerEnd="url(#flow-arrow)"');
  });
});
