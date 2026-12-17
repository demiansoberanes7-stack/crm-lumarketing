import { describe, expect, it } from "vitest";
import {
  AUTOMATION_WORKFLOW_STATES,
  AUTOMATION_WORKFLOW_VERSION_STATES,
  automationFlowExecutionIssues,
  validateAutomationFlowDefinition,
} from "@/lib/automation-workflows";

const validWorkflow = () => ({
  id: "flow_1",
  name: "Responder información",
  enabled: true,
  nodes: [
    { id: "trigger-1", type: "trigger", subtype: "message_keyword", label: "Disparo", x: 0, y: 0, config: { keywords: ["precio"] } },
    { id: "action-1", type: "action", subtype: "reply", label: "Respuesta", x: 300, y: 0, config: { text: "Te comparto información." } },
  ],
  edges: [{ id: "edge-1", from: "trigger-1", to: "action-1" }],
});

describe("modelo y contrato de workflow versionado", () => {
  it("acepta un grafo tipado con disparador, conexión y acción configurada", () => {
    const result = validateAutomationFlowDefinition(validWorkflow());
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.nodes).toHaveLength(2);
  });

  it.each([
    ["ID de nodo duplicado", () => ({ ...validWorkflow(), nodes: [validWorkflow().nodes[0], validWorkflow().nodes[0]] })],
    ["subtipo de acción bajo trigger", () => ({ ...validWorkflow(), nodes: [
      { ...validWorkflow().nodes[0], subtype: "reply" }, validWorkflow().nodes[1],
    ] })],
    ["referencia a nodo inexistente", () => ({ ...validWorkflow(), edges: [{ id: "edge-1", from: "trigger-1", to: "missing" }] })],
    ["ciclo", () => ({ ...validWorkflow(), edges: [
      { id: "edge-1", from: "trigger-1", to: "action-1" },
      { id: "edge-2", from: "action-1", to: "trigger-1" },
    ] })],
    ["nodo inalcanzable", () => ({ ...validWorkflow(), nodes: [
      ...validWorkflow().nodes,
      { id: "action-2", type: "action", subtype: "add_note", label: "Huérfano", x: 0, y: 200, config: { text: "Nota" } },
    ] })],
    ["acción sin configuración", () => ({ ...validWorkflow(), nodes: [
      validWorkflow().nodes[0], { ...validWorkflow().nodes[1], config: {} },
    ] })],
  ])("rechaza %s", (_caseName, makeGraph) => {
    expect(validateAutomationFlowDefinition(makeGraph()).success).toBe(false);
  });

  it("permite publicar el trigger new_lead conectado a lead.created", () => {
    const draft = {
      ...validWorkflow(),
      nodes: [
        { id: "trigger-1", type: "trigger", subtype: "new_lead", label: "Nuevo lead", x: 0, y: 0 },
        validWorkflow().nodes[1],
      ],
    };
    const parsed = validateAutomationFlowDefinition(draft);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(automationFlowExecutionIssues(parsed.data as never)).toEqual([]);
  });

  it("permite el trigger específico de alta de contacto", () => {
    const contactCreated = {
      ...validWorkflow(),
      nodes: [
        { id: "trigger-1", type: "trigger", subtype: "contact_created", label: "Contacto nuevo", x: 0, y: 0 },
        validWorkflow().nodes[1],
      ],
    };
    expect(validateAutomationFlowDefinition(contactCreated).success).toBe(true);
  });

  it("define estados separados para workflow y revisión", () => {
    const contract = validateAutomationFlowDefinition(validWorkflow());
    expect(contract.success).toBe(true);
    // Los estados persistidos son enums concretos en el modelo y en la migración,
    // no el booleano enabled del DTO legacy del editor.
    expect(AUTOMATION_WORKFLOW_STATES).toEqual(["draft", "active", "paused", "archived"]);
    expect(AUTOMATION_WORKFLOW_VERSION_STATES).toEqual(["draft", "published", "superseded"]);
  });
});
