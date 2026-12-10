import { eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizeFlow, type AutomationFlow, type FlowNode } from "@/lib/automation-flows";
import { getIntegration, saveIntegration } from "@/server/integrations";
import { sendProductToConversation } from "@/server/catalog/send";
import { addContactNote, updateContact } from "@/server/contacts";
import { sendText } from "@/server/inbox/send";
import { moveLeadToStage } from "@/server/leads/stage-history";

export async function getAutomationFlows(organizationId: string): Promise<AutomationFlow[]> {
  const integration = await getIntegration(organizationId, "automation_flows");
  const value = integration?.credentials?.flows;
  if (!Array.isArray(value)) return [];
  return value.map(normalizeFlow).filter((flow): flow is AutomationFlow => Boolean(flow));
}

export async function saveAutomationFlow(
  organizationId: string,
  flow: AutomationFlow
): Promise<AutomationFlow> {
  const current = await getAutomationFlows(organizationId);
  const next = { ...flow, updatedAt: new Date().toISOString() };
  const index = current.findIndex((item) => item.id === next.id);
  if (index >= 0) current[index] = next;
  else current.push(next);
  await saveIntegration(organizationId, "automation_flows", { flows: current.slice(0, 50) });
  return next;
}

export async function deleteAutomationFlow(organizationId: string, id: string): Promise<void> {
  const current = await getAutomationFlows(organizationId);
  await saveIntegration(organizationId, "automation_flows", {
    flows: current.filter((flow) => flow.id !== id),
  });
}

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function matchesKeywords(text: string, keywords: string[] | undefined): boolean {
  const body = normalize(text);
  const values = (keywords ?? []).map(normalize).filter(Boolean);
  return values.some((keyword) => body.includes(keyword));
}

async function executeNode(
  organizationId: string,
  actorUserId: string,
  conversationId: string,
  contactId: string,
  node: FlowNode
): Promise<{ ok: boolean; message: string }> {
  const config = node.config ?? {};
  try {
    if (node.subtype === "send_product") {
      if (!config.productId) return { ok: false, message: "Falta el producto del nodo." };
      await sendProductToConversation(organizationId, config.productId, conversationId);
      return { ok: true, message: `Ficha ${config.productId} enviada.` };
    }
    if (node.subtype === "reply") {
      if (!config.text?.trim()) return { ok: false, message: "Falta el texto de la respuesta." };
      await sendText({ organizationId, conversationId, text: config.text.trim(), humanAgentTagAllowed: true });
      return { ok: true, message: "Respuesta enviada." };
    }
    if (node.subtype === "set_status") {
      await updateContact({
        organizationId,
        actorUserId,
        contactId,
        customerStatus: config.status ?? null,
      });
      return { ok: true, message: `Estado ${config.status ?? "sin estado"} registrado.` };
    }
    if (node.subtype === "add_note") {
      if (!config.text?.trim()) return { ok: false, message: "Falta la nota." };
      await addContactNote({ organizationId, actorUserId, contactId, body: config.text.trim() });
      return { ok: true, message: "Nota registrada." };
    }
    if (node.subtype === "move_stage") {
      if (!config.stageId) return { ok: false, message: "Falta la etapa destino." };
      const [lead] = await getDb()
        .select({ id: schema.lead.id })
        .from(schema.lead)
        .where(scoped(
          schema.lead.organizationId,
          organizationId,
          eq(schema.lead.contactId, contactId),
          eq(schema.lead.isPrimary, true)
        ))
        .limit(1);
      if (!lead) return { ok: false, message: "El contacto no tiene etapa activa." };
      const result = await moveLeadToStage({
        organizationId,
        leadId: lead.id,
        toStageId: config.stageId,
        actorUserId: null,
        source: "sistema",
      });
      return result.ok ? { ok: true, message: "Etapa actualizada." } : { ok: false, message: `No se pudo mover la etapa: ${result.reason}` };
    }
    return { ok: false, message: "Nodo no ejecutable." };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Falló el nodo." };
  }
}

export type FlowRunInput = {
  organizationId: string;
  conversationId: string;
  contactId: string;
  actorUserId?: string;
  text?: string;
  toStageId?: string;
};

/** Ejecuta los flujos cuyo disparador coincide con el evento recibido. */
async function runFlows(
  input: FlowRunInput,
  disparador: "message_keyword" | "stage_change"
): Promise<{ executed: number; steps: string[] }> {
  const flows = (await getAutomationFlows(input.organizationId)).filter((flow) => flow.enabled);
  if (!flows.length) return { executed: 0, steps: [] };

  const db = getDb();
  const steps: string[] = [];
  let executed = 0;

  for (const flow of flows) {
    const trigger = flow.nodes.find((node) =>
      node.type === "trigger"
      && node.subtype === disparador
      && (disparador === "message_keyword"
        ? matchesKeywords(input.text ?? "", node.config?.keywords)
        : Boolean(input.toStageId && node.config?.stageId === input.toStageId))
    );
    if (!trigger) continue;

    const ruleId = `flow:${flow.id}`;
    const existing = await db
      .select({ id: schema.automationExecution.id })
      .from(schema.automationExecution)
      .where(
        scoped(
          schema.automationExecution.organizationId,
          input.organizationId,
          eq(schema.automationExecution.conversationId, input.conversationId),
          eq(schema.automationExecution.ruleId, ruleId),
          inArray(schema.automationExecution.status, ["queued", "running"])
        )
      )
      .orderBy(schema.automationExecution.createdAt)
      .limit(1);
    if (existing.length) continue;

    const executionId = newId("automationExecution");
    try {
      await db.insert(schema.automationExecution).values({
        id: executionId,
        organizationId: input.organizationId,
        conversationId: input.conversationId,
        ruleId,
        triggeredBy: disparador,
        status: "running",
        scheduledAt: new Date(),
        startedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    } catch (error) {
      if ((error as { code?: string }).code === "23505") continue;
      throw error;
    }

    const visited = new Set<string>();
    const queue = [trigger.id];
    while (queue.length) {
      const nodeId = queue.shift()!;
      if (visited.has(nodeId)) continue;
      visited.add(nodeId);
      const node = flow.nodes.find((item) => item.id === nodeId);
      if (!node) continue;
      if (node.type === "condition" && node.subtype === "keyword" && disparador === "message_keyword" && !matchesKeywords(input.text ?? "", node.config?.keywords)) {
        continue;
      }
      if (node.type === "action") {
        const result = await executeNode(
          input.organizationId,
          input.actorUserId ?? "",
          input.conversationId,
          input.contactId,
          node
        );
        steps.push(`${flow.name}: ${result.message}`);
      }
      for (const edge of flow.edges.filter((item) => item.from === nodeId)) queue.push(edge.to);
    }

    await db
      .update(schema.automationExecution)
      .set({ status: "sent", sentAt: new Date(), updatedAt: new Date() })
      .where(
        scoped(
          schema.automationExecution.organizationId,
          input.organizationId,
          eq(schema.automationExecution.id, executionId)
        )
      );
    executed++;
  }

  return { executed, steps };
}

/** Mensajes entrantes: dispara flujos con trigger `message_keyword`. */
export function runFlowsForMessage(input: FlowRunInput & { text: string }) {
  return runFlows(input, "message_keyword");
}

/** Cambio de etapa del pipeline: dispara flujos con trigger `stage_change`
 * configurados exactamente para la etapa de destino (por ID, no por nombre). */
export function runFlowsForStageChange(input: FlowRunInput & { toStageId: string }) {
  return runFlows(input, "stage_change");
}
