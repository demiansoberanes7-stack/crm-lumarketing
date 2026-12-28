import { eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizeFlow, type AutomationFlow, type FlowNode } from "@/lib/automation-flows";
import { getIntegration, saveIntegration } from "@/server/integrations";
import { sendProductToConversation } from "@/server/catalog/send";
import { addContactNote, updateContact } from "@/server/contacts";
import { sendText } from "@/server/inbox/send";
import { moveLeadToStage } from "@/server/leads/stage-history";
import { listEmailAccounts, sendEmail } from "@/server/email/service";
import { isSuspended } from "@/server/saas/access";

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
  conversationId: string | null,
  contactId: string,
  node: FlowNode
): Promise<{ ok: boolean; message: string }> {
  const config = node.config ?? {};
  try {
    if (node.subtype === "send_product") {
      if (!conversationId) return { ok: false, message: "Este nodo necesita una conversación." };
      if (!config.productId) return { ok: false, message: "Falta el producto del nodo." };
      await sendProductToConversation(organizationId, config.productId, conversationId);
      return { ok: true, message: `Ficha ${config.productId} enviada.` };
    }
    if (node.subtype === "reply") {
      if (!conversationId) return { ok: false, message: "Este nodo necesita una conversación." };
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
    if (node.subtype === "send_email") {
      if (!config.emailAccountId) return { ok: false, message: "Elige la cuenta de correo." };
      if (!config.subject?.trim()) return { ok: false, message: "Falta el asunto del correo." };
      if (!config.body?.trim()) return { ok: false, message: "Falta el cuerpo del correo." };

      const account = (await listEmailAccounts(organizationId)).find((item) => item.id === config.emailAccountId && item.enabled);
      if (!account) return { ok: false, message: "La cuenta de correo no existe o está apagada." };
      const memberIds = config.teamMemberIds ?? [];
      const members = memberIds.length
        ? await getDb()
          .select({ email: schema.user.email })
          .from(schema.member)
          .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
          .where(scoped(schema.member.organizationId, organizationId, inArray(schema.member.id, memberIds)))
        : [];
      const [contact] = await getDb()
        .select({ ficha: schema.contact.ficha })
        .from(schema.contact)
        .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
        .limit(1);
      const fichaEmail = contact?.ficha && typeof contact.ficha === "object" && !Array.isArray(contact.ficha)
        ? (contact.ficha as { email?: unknown }).email
        : null;
      const recipients = new Set<string>([
        ...(config.manualEmails ?? []),
        ...members.map((member) => member.email),
        ...(config.includeContactEmail && typeof fichaEmail === "string" ? [fichaEmail] : []),
      ].map((email) => email.trim().toLowerCase()).filter(Boolean));
      if (!recipients.size) return { ok: false, message: "Agrega al menos un destinatario." };
      for (const to of recipients) {
        await sendEmail(organizationId, account.id, { to, subject: config.subject.trim(), text: config.body.trim(), contactId });
      }
      return { ok: true, message: `Correo enviado a ${recipients.size} destinatario${recipients.size === 1 ? "" : "s"}.` };
    }
    return { ok: false, message: "Nodo no ejecutable." };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Falló el nodo." };
  }
}

export type FlowRunInput = {
  organizationId: string;
  conversationId?: string | null;
  contactId: string;
  actorUserId?: string;
  text?: string;
  toStageId?: string;
  toStageName?: string;
};

/** Ejecuta los flujos cuyo disparador coincide con el evento recibido. */
async function runFlows(
  input: FlowRunInput,
  disparador: "message_keyword" | "stage_change"
): Promise<{ executed: number; steps: string[] }> {
  if (await isSuspended(input.organizationId)) return { executed: 0, steps: [] };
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
            input.conversationId
              ? eq(schema.automationExecution.conversationId, input.conversationId)
             : isNull(schema.automationExecution.conversationId),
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
        conversationId: input.conversationId ?? null,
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

    try {
      const visited = new Set<string>();
      const queue = [trigger.id];
      let failedNode: string | null = null;
      while (queue.length) {
        const nodeId = queue.shift()!;
        if (visited.has(nodeId)) continue;
        visited.add(nodeId);
        const node = flow.nodes.find((item) => item.id === nodeId);
        if (!node) continue;
        const branch = node.type === "condition" && node.subtype === "keyword"
          ? (matchesKeywords(disparador === "stage_change" ? input.toStageName ?? "" : input.text ?? "", node.config?.keywords) ? "yes" : "no")
          : null;
        if (node.type === "action") {
          const result = await executeNode(
            input.organizationId,
            input.actorUserId ?? "",
            input.conversationId ?? null,
            input.contactId,
            node
          );
          const step = `${node.label}: ${result.message}`;
          steps.push(`${flow.name}: ${step}`);
          if (!result.ok) failedNode = step;
        }
        for (const edge of flow.edges.filter((item) => item.from === nodeId && (branch === null || (item.sourceHandle ?? "yes") === branch))) queue.push(edge.to);
      }

      const now = new Date();
      await db
        .update(schema.automationExecution)
        .set({
          status: failedNode ? "failed" : "sent",
          sentAt: failedNode ? null : now,
          error: failedNode,
          updatedAt: now,
        })
        .where(
          scoped(
            schema.automationExecution.organizationId,
            input.organizationId,
            eq(schema.automationExecution.id, executionId)
          )
        );
      if (!failedNode) executed++;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falló la ejecución del flujo.";
      await db
        .update(schema.automationExecution)
        .set({ status: "failed", error: message.slice(0, 1000), updatedAt: new Date() })
        .where(
          scoped(
            schema.automationExecution.organizationId,
            input.organizationId,
            eq(schema.automationExecution.id, executionId)
          )
        );
      steps.push(`${flow.name}: ${message}`);
    }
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
