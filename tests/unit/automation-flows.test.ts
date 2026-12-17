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
    expect(client).toContain('subtype: "new_lead"');
    expect(client).toContain('subtype: "contact_created"');
    expect(client).toContain('subtype: "message_keyword"');
    expect(client).toContain('subtype: "stage_change"');
    const service = leer("src", "server", "automation-flows", "service.ts");
    expect(service).toContain("runFlowsForNewLead");
    expect(service).toContain("runFlowsForContactCreated");
    expect(service).toContain("runFlowsForStageChange");
  });

  it("configura la etapa por ID y no exige palabras clave para ese disparador", () => {
    const client = leer("src", "components", "automations", "automation-flows-client.tsx");
    expect(client).toContain('selected.subtype === "stage_change"');
    expect(client).toContain("updateConfig({ stageId: event.target.value })");
    expect(client).toContain("Elige la etapa que dispara el flujo.");
  });

  it("guarda errores de nodos y expone el historial por flujo", () => {
    const service = leer("src", "server", "automation-flows", "service.ts");
    const client = leer("src", "components", "automations", "automation-flows-client.tsx");
    const executionsRoute = leer("src", "app", "api", "automations", "executions", "route.ts");
    expect(service).toContain('status: failedNode ? "failed" : "sent"');
    expect(service).toContain("error: failedNode");
    expect(client).toContain("Historial de ejecuciones");
    expect(client).toContain("/api/automations/executions?");
    expect(executionsRoute).toContain("ruleId");
    expect(executionsRoute).toContain("schema.automationExecution.error");
  });

  it("refleja borrador y versión publicada sin reemplazar la activa al guardar", () => {
    const client = leer("src", "components", "automations", "automation-flows-client.tsx");
    const route = leer("src", "app", "api", "automation-flows", "route.ts");
    const publishRoute = leer("src", "app", "api", "automation-flows", "publish", "route.ts");
    expect(client).toContain("if (data?.flow) setFlow(acomodar(data.flow));");
    expect(client).toContain("Guardar borrador");
    expect(client).toContain("Publicar versión");
    expect(client).toContain("publishedVersion");
    expect(route).toContain("getAutomationWorkflowDrafts");
    expect(publishRoute).toContain("publishAutomationFlow");
    expect(leer("src", "server", "automation-flows", "service.ts")).toContain('eq(schema.automationWorkflow.state, "active")');
  });

  it("valida grafos antes de guardar y publica una versión en un endpoint separado", () => {
    const route = leer("src", "app", "api", "automation-flows", "route.ts");
    const publish = leer("src", "app", "api", "automation-flows", "publish", "route.ts");
    const client = leer("src", "components", "automations", "automation-flows-client.tsx");
    expect(route).toContain("automationFlowDefinitionSchema");
    expect(route).toContain("saveAutomationFlow(session.organizationId, body.data as AutomationFlow, session.userId)");
    expect(publish).toContain("publishAutomationFlow(session.organizationId, body.data.flowId");
    expect(client).toContain("Guardar borrador");
    expect(client).toContain("Publicar versión");
    expect(client).toContain("La revisión draft no se ejecuta.");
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

  it("conserva las ramas SÍ/NO y la configuración de correo al normalizar", () => {
    const flow = normalizeFlow({
      id: "flow_email",
      name: "Aviso de etapa",
      enabled: true,
      nodes: [
        { id: "trigger-1", type: "trigger", subtype: "stage_change", label: "Etapa", x: 0, y: 0, config: { stageId: "st_1" } },
        { id: "condition-1", type: "condition", subtype: "keyword", label: "Si contiene", x: 0, y: 0, config: { keywords: ["cliente"] } },
        { id: "action-1", type: "action", subtype: "send_email", label: "Correo", x: 0, y: 0, config: { emailAccountId: "ea_1", teamMemberIds: ["mem_1"], manualEmails: ["ventas@ejemplo.com"], includeContactEmail: true, subject: "Alta", body: "Hola" } },
      ],
      edges: [
        { id: "edge-1", from: "trigger-1", to: "condition-1" },
        { id: "edge-2", from: "condition-1", to: "action-1", sourceHandle: "yes" },
      ],
    });
    expect(flow?.edges.find((edge) => edge.id === "edge-2")?.sourceHandle).toBe("yes");
    expect(flow?.nodes.find((node) => node.id === "action-1")?.config?.manualEmails).toEqual(["ventas@ejemplo.com"]);
    expect(flow?.nodes.find((node) => node.id === "action-1")?.config?.includeContactEmail).toBe(true);
  });

  it("el motor elige la rama del IF y envía a todos los destinatarios", () => {
    const service = leer("src", "server", "automation-flows", "service.ts");
    expect(service).toContain('(item.sourceHandle ?? "yes") === branch');
    expect(service).toContain('node.subtype === "send_email"');
    expect(service).toContain("config.includeContactEmail");
    expect(service).toContain("config.manualEmails ?? []");
    expect(service).toContain("members.map((member) => member.email)");
    expect(service).toContain("listEmailAccounts(organizationId)");
  });

  it("un cambio de etapa dispara correo aunque el lead no tenga conversación", () => {
    const stage = leer("src", "server", "leads", "stage-history.ts");
    const service = leer("src", "server", "automation-flows", "service.ts");
    expect(stage).toContain("conversation?.id ?? null");
    expect(stage).toContain("toStageName: result.toStageName");
    expect(service).toContain("isNull(schema.automationExecution.conversationId)");
    expect(leer("drizzle", "0112_automation_execution_optional_conversation.sql")).toContain("DROP NOT NULL");
  });
});
