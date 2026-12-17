import { desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizeFlow, type AutomationFlow, type FlowNode } from "@/lib/automation-flows";
import { automationFlowExecutionIssues, validateAutomationFlowDefinition } from "@/lib/automation-workflows";
import { getIntegration } from "@/server/integrations";
import { sendProductToConversation } from "@/server/catalog/send";
import { sendText } from "@/server/inbox/send";
import {
  AUTOMATION_ACTIONS,
  automationContext,
  runAutomationAction,
  type AutomationActionType,
} from "@/server/automation-actions";
import { listEmailAccounts, sendEmail } from "@/server/email/service";

export type AutomationWorkflowDraft = {
  flow: AutomationFlow;
  workflowState: "draft" | "active" | "paused" | "archived";
  draftVersion: number;
  publishedVersion: number | null;
};

type ExecutableAutomationFlow = AutomationFlow & {
  executionActorUserId: string;
  executionActorRole: "owner" | "admin";
};

function hashDefinition(flow: AutomationFlow): string {
  return createHash("sha256").update(JSON.stringify(flow)).digest("hex");
}

async function importLegacyWorkflows(organizationId: string): Promise<void> {
  const db = getDb();
  const [owner] = await db.select({ userId: schema.member.userId })
    .from(schema.member)
    .where(scoped(schema.member.organizationId, organizationId, eq(schema.member.role, "owner")))
    .limit(1);
  const rows = await db.select({ workflowKey: schema.automationWorkflow.workflowKey })
    .from(schema.automationWorkflow)
    .where(scoped(schema.automationWorkflow.organizationId, organizationId));
  const existingKeys = new Set(rows.map((row) => row.workflowKey));
  const integration = await getIntegration(organizationId, "automation_flows");
  const legacy = integration?.credentials?.flows;
  if (!Array.isArray(legacy)) return;
  for (const value of legacy) {
    const flow = normalizeFlow(value);
    if (!flow || existingKeys.has(flow.id)) continue;

    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:automation-workflow:${flow.id}`}))`);
      const workflowId = newId("automationWorkflow");
      const now = new Date();
      const createdAt = flow.updatedAt && !Number.isNaN(Date.parse(flow.updatedAt)) ? new Date(flow.updatedAt) : now;
      const [inserted] = await tx.insert(schema.automationWorkflow).values({
        id: workflowId,
        organizationId,
        workflowKey: flow.id,
        name: flow.name,
        state: flow.enabled ? "active" : "paused",
        createdBy: owner?.userId ?? null,
        updatedBy: owner?.userId ?? null,
        draftVersion: 2,
        publishedVersion: 1,
        createdAt,
        updatedAt: now,
      }).onConflictDoNothing({
        target: [schema.automationWorkflow.organizationId, schema.automationWorkflow.workflowKey],
      }).returning({ id: schema.automationWorkflow.id });
      if (!inserted) return;

      const published = { ...flow };
      const draft = { ...flow, updatedAt: now.toISOString() };
      await tx.insert(schema.automationWorkflowVersion).values([
        {
          id: newId("automationWorkflowVersion"),
          organizationId,
          workflowId,
          version: 1,
          state: "published",
          definition: published,
          definitionSha256: hashDefinition(published),
          createdBy: owner?.userId ?? null,
          createdAt,
          publishedAt: createdAt,
        },
        {
          id: newId("automationWorkflowVersion"),
          organizationId,
          workflowId,
          version: 2,
          state: "draft",
          definition: draft,
          definitionSha256: hashDefinition(draft),
          createdBy: owner?.userId ?? null,
          createdAt: now,
        },
      ]);
    });
    existingKeys.add(flow.id);
  }
}

export async function getAutomationFlows(organizationId: string): Promise<ExecutableAutomationFlow[]> {
  await importLegacyWorkflows(organizationId);
  const workflows = await getDb().select().from(schema.automationWorkflow).where(
    scoped(
      schema.automationWorkflow.organizationId,
      organizationId,
      eq(schema.automationWorkflow.state, "active")
    )
  );
  const flows: ExecutableAutomationFlow[] = [];
  for (const workflow of workflows) {
    if (workflow.publishedVersion === null) continue;
    const [version] = await getDb().select().from(schema.automationWorkflowVersion).where(
      scoped(
        schema.automationWorkflowVersion.organizationId,
        organizationId,
        eq(schema.automationWorkflowVersion.workflowId, workflow.id),
        eq(schema.automationWorkflowVersion.version, workflow.publishedVersion),
        eq(schema.automationWorkflowVersion.state, "published")
      )
    ).limit(1);
    const flow = normalizeFlow(version?.definition);
    const actorUserId = version?.createdBy ?? workflow.createdBy;
    if (!flow?.enabled || !actorUserId) continue;
    const [actor] = await getDb().select({ role: schema.member.role })
      .from(schema.member)
      .where(scoped(
        schema.member.organizationId,
        organizationId,
        eq(schema.member.userId, actorUserId)
      ))
      .limit(1);
    // Las acciones de una automatización corren con la autoridad del usuario
    // que creó la revisión publicada. La baja o degradación del miembro revoca
    // esa autoridad sin confiar en el payload del evento.
    if (actor?.role !== "owner" && actor?.role !== "admin") continue;
    flows.push({ ...flow, executionActorUserId: actorUserId, executionActorRole: actor.role });
  }
  return flows;
}

export async function getAutomationWorkflowDrafts(organizationId: string): Promise<AutomationWorkflowDraft[]> {
  await importLegacyWorkflows(organizationId);
  const workflows = await getDb().select().from(schema.automationWorkflow).where(
    scoped(schema.automationWorkflow.organizationId, organizationId)
  );
  const drafts: AutomationWorkflowDraft[] = [];
  for (const workflow of workflows) {
    if (workflow.state === "archived" || workflow.draftVersion === null) continue;
    const [version] = await getDb().select().from(schema.automationWorkflowVersion).where(
      scoped(
        schema.automationWorkflowVersion.organizationId,
        organizationId,
        eq(schema.automationWorkflowVersion.workflowId, workflow.id),
        eq(schema.automationWorkflowVersion.version, workflow.draftVersion),
        eq(schema.automationWorkflowVersion.state, "draft")
      )
    ).limit(1);
    const flow = normalizeFlow(version?.definition);
    if (flow) drafts.push({
      flow,
      workflowState: workflow.state as AutomationWorkflowDraft["workflowState"],
      draftVersion: workflow.draftVersion,
      publishedVersion: workflow.publishedVersion,
    });
  }
  return drafts;
}

export async function saveAutomationFlow(
  organizationId: string,
  flow: AutomationFlow,
  actorUserId: string | null = null,
): Promise<AutomationFlow> {
  const parsed = validateAutomationFlowDefinition(flow);
  if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => issue.message).join("; "));
  await importLegacyWorkflows(organizationId);
  const next = { ...parsed.data, updatedAt: new Date().toISOString() } as AutomationFlow;
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:automation-workflow:${next.id}`}))`);
    let [workflow] = await tx.select().from(schema.automationWorkflow).where(
      scoped(schema.automationWorkflow.organizationId, organizationId, eq(schema.automationWorkflow.workflowKey, next.id))
    ).limit(1);
    const now = new Date();
    if (!workflow) {
      const [created] = await tx.insert(schema.automationWorkflow).values({
        id: newId("automationWorkflow"),
        organizationId,
        workflowKey: next.id,
        name: next.name,
        state: "draft",
        draftVersion: null,
        publishedVersion: null,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        createdAt: now,
        updatedAt: now,
      }).returning();
      workflow = created;
    }
    if (!workflow) throw new Error("No se pudo crear el workflow tenant-scoped");
    if (workflow.draftVersion !== null) {
      await tx.update(schema.automationWorkflowVersion).set({ state: "superseded" }).where(
        scoped(
          schema.automationWorkflowVersion.organizationId,
          organizationId,
          eq(schema.automationWorkflowVersion.workflowId, workflow.id),
          eq(schema.automationWorkflowVersion.version, workflow.draftVersion),
          eq(schema.automationWorkflowVersion.state, "draft")
        )
      );
    }
    const [latest] = await tx.select({ version: schema.automationWorkflowVersion.version })
      .from(schema.automationWorkflowVersion)
      .where(scoped(
        schema.automationWorkflowVersion.organizationId,
        organizationId,
        eq(schema.automationWorkflowVersion.workflowId, workflow.id)
      ))
      .orderBy(desc(schema.automationWorkflowVersion.version))
      .limit(1);
    const versionNumber = (latest?.version ?? 0) + 1;
    await tx.insert(schema.automationWorkflowVersion).values({
      id: newId("automationWorkflowVersion"),
      organizationId,
      workflowId: workflow.id,
      version: versionNumber,
      state: "draft",
      definition: next,
      definitionSha256: hashDefinition(next),
      createdBy: actorUserId,
      createdAt: now,
    });
    await tx.update(schema.automationWorkflow).set({
      name: next.name,
      state: workflow.state === "archived"
        ? (workflow.publishedVersion === null ? "draft" : "paused")
        : (workflow.publishedVersion === null ? "draft" : workflow.state),
      draftVersion: versionNumber,
      updatedBy: actorUserId,
      updatedAt: now,
    }).where(scoped(schema.automationWorkflow.organizationId, organizationId, eq(schema.automationWorkflow.id, workflow.id)));
  });
  return next;
}

export async function publishAutomationFlow(organizationId: string, workflowKey: string, actorUserId: string | null = null): Promise<AutomationFlow | null> {
  await importLegacyWorkflows(organizationId);
  const db = getDb();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:automation-workflow:${workflowKey}`}))`);
    const [workflow] = await tx.select().from(schema.automationWorkflow).where(
      scoped(schema.automationWorkflow.organizationId, organizationId, eq(schema.automationWorkflow.workflowKey, workflowKey))
    ).limit(1);
    if (!workflow || workflow.draftVersion === null) return null;
    const [draft] = await tx.select().from(schema.automationWorkflowVersion).where(
      scoped(
        schema.automationWorkflowVersion.organizationId,
        organizationId,
        eq(schema.automationWorkflowVersion.workflowId, workflow.id),
        eq(schema.automationWorkflowVersion.version, workflow.draftVersion),
        eq(schema.automationWorkflowVersion.state, "draft")
      )
    ).limit(1);
    if (!draft) return null;
    const parsed = validateAutomationFlowDefinition(draft.definition);
    if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => issue.message).join("; "));
    const executionIssues = automationFlowExecutionIssues(parsed.data as AutomationFlow);
    if (executionIssues.length) throw new Error(executionIssues.join("; "));
    const now = new Date();
    const definition = { ...parsed.data, updatedAt: now.toISOString() } as AutomationFlow;
    await tx.update(schema.automationWorkflowVersion).set({
      state: "published",
      publishedAt: now,
      createdBy: actorUserId,
    }).where(scoped(schema.automationWorkflowVersion.organizationId, organizationId, eq(schema.automationWorkflowVersion.id, draft.id)));
    const [latest] = await tx.select({ version: schema.automationWorkflowVersion.version })
      .from(schema.automationWorkflowVersion)
      .where(scoped(
        schema.automationWorkflowVersion.organizationId,
        organizationId,
        eq(schema.automationWorkflowVersion.workflowId, workflow.id)
      ))
      .orderBy(desc(schema.automationWorkflowVersion.version))
      .limit(1);
    const nextVersion = (latest?.version ?? draft.version) + 1;
    const nextDraft = { ...definition };
    await tx.insert(schema.automationWorkflowVersion).values({
      id: newId("automationWorkflowVersion"),
      organizationId,
      workflowId: workflow.id,
      version: nextVersion,
      state: "draft",
      definition: nextDraft,
      definitionSha256: hashDefinition(nextDraft),
      createdBy: actorUserId,
      createdAt: now,
    });
    await tx.update(schema.automationWorkflow).set({
      name: definition.name,
      state: definition.enabled ? "active" : "paused",
      draftVersion: nextVersion,
      publishedVersion: draft.version,
      createdBy: workflow.createdBy ?? actorUserId,
      updatedBy: actorUserId,
      updatedAt: now,
    }).where(scoped(schema.automationWorkflow.organizationId, organizationId, eq(schema.automationWorkflow.id, workflow.id)));
    return nextDraft;
  });
}

export async function deleteAutomationFlow(organizationId: string, id: string, actorUserId: string | null = null): Promise<void> {
  await importLegacyWorkflows(organizationId);
  const [workflow] = await getDb().select({ id: schema.automationWorkflow.id })
    .from(schema.automationWorkflow)
    .where(scoped(schema.automationWorkflow.organizationId, organizationId, eq(schema.automationWorkflow.workflowKey, id)))
    .limit(1);
  if (!workflow) return;
  await getDb().update(schema.automationWorkflow).set({ state: "archived", updatedBy: actorUserId, updatedAt: new Date() })
    .where(scoped(schema.automationWorkflow.organizationId, organizationId, eq(schema.automationWorkflow.id, workflow.id)));
}

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function matchesKeywords(text: string, keywords: string[] | undefined): boolean {
  const body = normalize(text);
  const values = (keywords ?? []).map(normalize).filter(Boolean);
  return values.some((keyword) => body.includes(keyword));
}

function isRegisteredAction(subtype: string): subtype is AutomationActionType {
  return Object.prototype.hasOwnProperty.call(AUTOMATION_ACTIONS, subtype);
}

/** Traduce la configuración del nodo a parámetros del contrato de la acción. */
function actionParams(type: AutomationActionType, config: Record<string, unknown>): unknown {
  switch (type) {
    case "set_status":
      return { customerStatus: config.status ?? null };
    case "assign_owner":
      return { assignedUserId: config.assignedUserId ?? null };
    case "add_note":
      return { text: config.text ?? "" };
    case "move_stage":
      return { stageId: config.stageId ?? "" };
  }
}

async function executeNode(
  organizationId: string,
  actorUserId: string,
  actorRole: "owner" | "admin",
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
    // Prompt 39: las cuatro acciones de dominio pasan por el registro tipado.
    if (isRegisteredAction(node.subtype)) {
      const params = actionParams(node.subtype, config);
      return runAutomationAction({
        type: node.subtype,
        ctx: automationContext({ organizationId, actorUserId: actorUserId || null, actorRole }),
        contactId,
        params,
      });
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
  disparador: "message_keyword" | "stage_change" | "new_lead" | "contact_created"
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
        : disparador === "stage_change"
          ? Boolean(input.toStageId && node.config?.stageId === input.toStageId)
          : true)
    );
    if (!trigger) continue;

    // Las altas y los cambios de etapa no necesariamente tienen conversación.
    // Aislar la clave activa por contacto evita que un evento bloquee a otro
    // contacto que dispara el mismo workflow al mismo tiempo.
    const targetKey = input.conversationId
      ? `conversation:${input.conversationId}`
      : `contact:${input.contactId}`;
    const ruleId = `flow:${flow.id}:${targetKey}`;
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
            flow.executionActorUserId,
            flow.executionActorRole,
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

/** Alta de oportunidad: dispara el nodo `new_lead` de la revisión publicada. */
export function runFlowsForNewLead(input: FlowRunInput) {
  return runFlows(input, "new_lead");
}

/** Alta de contacto: dispara exclusivamente el nodo `contact_created`. */
export function runFlowsForContactCreated(input: FlowRunInput) {
  return runFlows(input, "contact_created");
}
