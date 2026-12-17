import { z } from "zod";
import {
  FLOW_ACTIONS,
  FLOW_CONDITIONS,
  FLOW_NODE_TYPES,
  FLOW_TRIGGERS,
  type AutomationFlow,
  type FlowNode,
} from "@/lib/automation-flows";

export const AUTOMATION_WORKFLOW_STATES = ["draft", "active", "paused", "archived"] as const;
export const AUTOMATION_WORKFLOW_VERSION_STATES = ["draft", "published", "superseded"] as const;
export type AutomationWorkflowState = (typeof AUTOMATION_WORKFLOW_STATES)[number];
export type AutomationWorkflowVersionState = (typeof AUTOMATION_WORKFLOW_VERSION_STATES)[number];

export type AutomationWorkflowRecord = {
  id: string;
  organizationId: string;
  workflowKey: string;
  name: string;
  state: AutomationWorkflowState;
  draftVersion: number | null;
  publishedVersion: number | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AutomationWorkflowVersionRecord = {
  id: string;
  organizationId: string;
  workflowId: string;
  version: number;
  state: AutomationWorkflowVersionState;
  definition: AutomationFlow;
  definitionSha256: string;
  createdAt: Date;
  publishedAt: Date | null;
};

const configSchema = z.object({
  keywords: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  text: z.string().max(4000).optional(),
  productId: z.string().max(120).optional(),
  status: z.enum(["activo", "pausado", "cerrado", "perdido"]).nullable().optional(),
  stageId: z.string().max(120).optional(),
  delayMinutes: z.number().int().min(0).max(10080).optional(),
  emailAccountId: z.string().max(120).optional(),
  teamMemberIds: z.array(z.string().min(1).max(120)).max(50).optional(),
  manualEmails: z.array(z.string().email().max(320)).max(50).optional(),
  includeContactEmail: z.boolean().optional(),
  subject: z.string().max(998).optional(),
  body: z.string().max(10000).optional(),
}).strict();

const nodeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  type: z.enum(FLOW_NODE_TYPES),
  subtype: z.enum([...FLOW_TRIGGERS, ...FLOW_CONDITIONS, ...FLOW_ACTIONS] as [string, ...string[]]),
  label: z.string().trim().min(1).max(120),
  x: z.number().finite().min(0).max(4000),
  y: z.number().finite().min(0).max(4000),
  config: configSchema.optional(),
}).strict();

const edgeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  from: z.string().trim().min(1).max(80),
  to: z.string().trim().min(1).max(80),
  sourceHandle: z.enum(["yes", "no"]).optional(),
}).strict();

function addIssue(ctx: z.RefinementCtx, message: string, path: Array<string | number> = []) {
  ctx.addIssue({ code: "custom", message, path });
}

function validateNodeConfig(node: FlowNode, ctx: z.RefinementCtx, index: number): void {
  const config = node.config ?? {};
  const path = ["nodes", index, "config"];
  const requires = (condition: unknown, message: string) => {
    if (!condition) addIssue(ctx, message, path);
  };

  if (node.type === "trigger") {
    if (!(FLOW_TRIGGERS as readonly string[]).includes(node.subtype)) {
      addIssue(ctx, "El subtipo no pertenece a un disparador", ["nodes", index, "subtype"]);
      return;
    }
    if (node.subtype === "message_keyword") requires(config.keywords?.length, "El disparador necesita palabras clave");
    if (node.subtype === "stage_change") requires(config.stageId?.trim(), "El disparador necesita una etapa");
  } else if (node.type === "condition") {
    if (!(FLOW_CONDITIONS as readonly string[]).includes(node.subtype)) {
      addIssue(ctx, "El subtipo no pertenece a una condición", ["nodes", index, "subtype"]);
      return;
    }
    if (node.subtype === "keyword") requires(config.keywords?.length, "La condición necesita palabras clave");
    if (node.subtype === "status") requires(config.status, "La condición necesita un estado");
    if (node.subtype === "stage") requires(config.stageId?.trim(), "La condición necesita una etapa");
  } else {
    if (!(FLOW_ACTIONS as readonly string[]).includes(node.subtype)) {
      addIssue(ctx, "El subtipo no pertenece a una acción", ["nodes", index, "subtype"]);
      return;
    }
    if (node.subtype === "send_product") requires(config.productId?.trim(), "La acción necesita un producto");
    if (node.subtype === "reply" || node.subtype === "add_note") requires(config.text?.trim(), "La acción necesita texto");
    if (node.subtype === "set_status") requires(config.status, "La acción necesita un estado");
    if (node.subtype === "assign_owner") requires(config.assignedUserId?.trim(), "La acción necesita un responsable");
    if (node.subtype === "move_stage") requires(config.stageId?.trim(), "La acción necesita una etapa");
    if (node.subtype === "send_email") {
      requires(config.emailAccountId?.trim(), "La acción necesita una cuenta de correo");
      requires(config.subject?.trim(), "La acción necesita asunto");
      requires(config.body?.trim(), "La acción necesita cuerpo");
      requires(Boolean(config.teamMemberIds?.length || config.manualEmails?.length || config.includeContactEmail), "La acción necesita destinatarios");
    }
  }
}

/**
 * Contrato estricto para cualquier grafo nuevo o editado. Los datos legacy se
 * leen con normalizeFlow() y no pasan por esta validación hasta que el usuario
 * guarde o publique una nueva versión.
 */
export const automationFlowDefinitionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  enabled: z.boolean().default(true),
  nodes: z.array(nodeSchema).min(1).max(60),
  edges: z.array(edgeSchema).max(120).default([]),
  updatedAt: z.string().datetime().optional(),
}).strict().superRefine((flow, ctx) => {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  flow.nodes.forEach((node, index) => {
    if (nodeIds.has(node.id)) addIssue(ctx, `ID de nodo duplicado: ${node.id}`, ["nodes", index, "id"]);
    nodeIds.add(node.id);
    validateNodeConfig(node as FlowNode, ctx, index);
  });
  flow.edges.forEach((edge, index) => {
    if (edgeIds.has(edge.id)) addIssue(ctx, `ID de conexión duplicado: ${edge.id}`, ["edges", index, "id"]);
    edgeIds.add(edge.id);
  });

  const triggers = flow.nodes.filter((node) => node.type === "trigger");
  if (triggers.length !== 1) addIssue(ctx, "El flujo debe tener exactamente un disparador", ["nodes"]);
  const trigger = triggers[0];
  const adjacency = new Map(flow.nodes.map((node) => [node.id, [] as string[]]));
  const indegree = new Map(flow.nodes.map((node) => [node.id, 0]));
  const branches = new Map<string, Set<string>>();
  flow.edges.forEach((edge, index) => {
    const from = flow.nodes.find((node) => node.id === edge.from);
    const to = flow.nodes.find((node) => node.id === edge.to);
    if (!from || !to) {
      addIssue(ctx, "La conexión referencia un nodo inexistente", ["edges", index]);
      return;
    }
    if (edge.from === edge.to) addIssue(ctx, "Un nodo no puede conectarse consigo mismo", ["edges", index]);
    if (to.type === "trigger") addIssue(ctx, "Un disparador no puede tener conexiones entrantes", ["edges", index]);
    if (from.type === "condition") {
      if (!edge.sourceHandle) addIssue(ctx, "Las conexiones de una condición deben indicar rama sí/no", ["edges", index, "sourceHandle"]);
      else {
        const seen = branches.get(from.id) ?? new Set<string>();
        if (seen.has(edge.sourceHandle)) addIssue(ctx, `La rama ${edge.sourceHandle} está conectada más de una vez`, ["edges", index, "sourceHandle"]);
        seen.add(edge.sourceHandle);
        branches.set(from.id, seen);
      }
    } else if (edge.sourceHandle) {
      addIssue(ctx, "Solo las condiciones pueden definir una rama", ["edges", index, "sourceHandle"]);
    }
    adjacency.get(from.id)?.push(to.id);
    indegree.set(to.id, (indegree.get(to.id) ?? 0) + 1);
  });

  if (!trigger) return;
  const reachable = new Set<string>();
  const queue = [trigger.id];
  while (queue.length) {
    const nodeId = queue.shift()!;
    if (reachable.has(nodeId)) continue;
    reachable.add(nodeId);
    for (const next of adjacency.get(nodeId) ?? []) queue.push(next);
  }
  if (flow.nodes.some((node) => !reachable.has(node.id))) addIssue(ctx, "Todos los nodos deben ser alcanzables desde el disparador", ["nodes"]);
  if (!flow.nodes.some((node) => node.type === "action" && reachable.has(node.id))) addIssue(ctx, "El flujo debe alcanzar al menos una acción", ["nodes"]);

  // Kahn's algorithm detects cycles even when they are downstream of a branch.
  const degrees = new Map(indegree);
  const roots = flow.nodes.filter((node) => degrees.get(node.id) === 0).map((node) => node.id);
  let visited = 0;
  while (roots.length) {
    const current = roots.shift()!;
    visited++;
    for (const next of adjacency.get(current) ?? []) {
      const degree = (degrees.get(next) ?? 0) - 1;
      degrees.set(next, degree);
      if (degree === 0) roots.push(next);
    }
  }
  if (visited !== flow.nodes.length) addIssue(ctx, "El grafo contiene un ciclo", ["edges"]);
});

export function validateAutomationFlowDefinition(value: unknown) {
  return automationFlowDefinitionSchema.safeParse(value);
}

/** El modelo conserva subtipos aunque algunos evaluadores todavía no existan. */
export function automationFlowExecutionIssues(flow: AutomationFlow): string[] {
  const issues: string[] = [];
  for (const node of flow.nodes) {
    if (node.type === "condition" && (node.subtype === "status" || node.subtype === "stage")) {
      issues.push(`La condición ${node.subtype} no está conectada al evaluador actual (${node.label}).`);
    }
  }
  return issues;
}
