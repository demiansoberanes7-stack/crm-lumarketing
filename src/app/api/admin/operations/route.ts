import { and, desc, eq, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { performance } from "node:perf_hooks";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { ACCESS_LOG_DAYS, clearActivitySchema, operationSchema } from "@/lib/admin-operations";
import { getDb, schema } from "@/lib/db";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { getConnectionsStatus } from "@/server/connections/status";
import { getIntegration, type IntegrationProvider } from "@/server/integrations";
import { testGa4ConnectionState, testGoogleAdsConnection, testMetaAdsConnection } from "@/server/integrations/test-connection";

export const dynamic = "force-dynamic";

async function operatorEmail(userId: string): Promise<string | null> {
  const [user] = await getDb().select({ email: schema.user.email })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);
  return user?.email ?? null;
}

export const GET = withOwner(async (session, req: Request) => {
  if (!(await isInstanceOwner(session.userId))) {
    return apiError(403, "not_instance_owner", "Solo quien opera esta instancia puede ver sus operaciones.");
  }
  const db = getDb();
  const organizations = await db.select({ id: schema.organization.id, name: schema.organization.name })
    .from(schema.organization)
    .orderBy(schema.organization.name);
  const requestedOrganizationId = new URL(req.url).searchParams.get("organizationId");
  if (requestedOrganizationId && !organizations.some((item) => item.id === requestedOrganizationId)) {
    return apiError(404, "organization_not_found", "Negocio no encontrado en esta instancia.");
  }
  const selectedOrganizationId = requestedOrganizationId ?? organizations[0]?.id ?? null;
  const [queueRows, failedWebhooks, pendingAgentTurns, pendingAutomations, recentActivities] = await Promise.all([
    db.execute(sql`
      SELECT queue, status, count(*)::int AS count
      FROM (
        SELECT 'turno_ia' AS queue,
          CASE WHEN status = 'queued' AND run_at > now() THEN 'scheduled' ELSE status END AS status
          FROM agent_turn
        UNION ALL
        SELECT 'webhook_entrante',
          CASE
            WHEN status = 'pending' AND locked_until > now() THEN 'running'
            WHEN status = 'pending' AND run_at > now() THEN 'scheduled'
            WHEN status = 'pending' THEN 'queued'
            ELSE status
          END
          FROM inbound_webhook_event
        UNION ALL
        SELECT 'automatizacion',
          CASE WHEN status = 'queued' AND scheduled_at > now() THEN 'scheduled' ELSE status END
          FROM automation_execution
        UNION ALL
        SELECT 'destinatario_campana',
          CASE
            WHEN status = 'sending' THEN 'running'
            WHEN status = 'queued' AND scheduled_at > now() THEN 'scheduled'
            WHEN status = 'waiting_window' THEN 'scheduled'
            ELSE status
          END
          FROM broadcast_recipient
        UNION ALL SELECT 'webhook_saliente', status FROM outbound_delivery
      ) AS jobs
      GROUP BY queue, status
      ORDER BY queue, status
    `),
    db.select({ id: schema.inboundWebhookEvent.id, organizationId: schema.inboundWebhookEvent.organizationId, attempts: schema.inboundWebhookEvent.attempts, receivedAt: schema.inboundWebhookEvent.receivedAt })
      .from(schema.inboundWebhookEvent)
      .where(eq(schema.inboundWebhookEvent.status, "failed"))
      .orderBy(desc(schema.inboundWebhookEvent.receivedAt))
      .limit(20),
    db.select({ id: schema.agentTurn.id, organizationId: schema.agentTurn.organizationId, runAt: schema.agentTurn.runAt, createdAt: schema.agentTurn.createdAt })
      .from(schema.agentTurn)
      .where(eq(schema.agentTurn.status, "queued"))
      .orderBy(schema.agentTurn.runAt)
      .limit(15),
    db.select({ id: schema.automationExecution.id, organizationId: schema.automationExecution.organizationId, scheduledAt: schema.automationExecution.scheduledAt, createdAt: schema.automationExecution.createdAt })
      .from(schema.automationExecution)
      .where(eq(schema.automationExecution.status, "queued"))
      .orderBy(schema.automationExecution.scheduledAt)
      .limit(15),
    db.select({ id: schema.instanceAdminAudit.id, actorEmail: schema.instanceAdminAudit.actorEmail, action: schema.instanceAdminAudit.action, targetOrganizationName: schema.instanceAdminAudit.targetOrganizationName, metadata: schema.instanceAdminAudit.metadata, createdAt: schema.instanceAdminAudit.createdAt })
      .from(schema.instanceAdminAudit)
      .orderBy(desc(schema.instanceAdminAudit.createdAt))
      .limit(30),
  ]);
  const organizationNames = new Map(organizations.map((item) => [item.id, item.name]));
  const pendingJobs = [
    ...pendingAgentTurns.map((job) => ({ queue: "turno_ia", id: job.id, organizationId: job.organizationId, scheduledAt: job.runAt, createdAt: job.createdAt })),
    ...pendingAutomations.map((job) => ({ queue: "automatizacion", id: job.id, organizationId: job.organizationId, scheduledAt: job.scheduledAt, createdAt: job.createdAt })),
  ]
    .sort((left, right) => left.scheduledAt.getTime() - right.scheduledAt.getTime())
    .slice(0, 25)
    .map((job) => ({ ...job, organizationName: organizationNames.get(job.organizationId) ?? "Negocio sin nombre" }));
  const connections = selectedOrganizationId
    ? await getConnectionsStatus(selectedOrganizationId).then((value) => ({ status: value.status, note: "Configuración guardada; no equivale a prueba en vivo." })).catch(() => null)
    : null;
  return Response.json({
    generatedAt: new Date().toISOString(),
    organizations,
    selectedOrganizationId,
    connections,
    queues: queueRows,
    pendingJobs,
    failedWebhooks: failedWebhooks.map((event) => ({
      ...event,
      organizationName: organizationNames.get(event.organizationId) ?? "Negocio sin nombre",
    })),
    activities: recentActivities,
    unsupportedOperations: [{ key: "reindex", reason: "El CRM no tiene un índice externo independiente que reconstruir." }],
  }, { headers: { "cache-control": "no-store" } });
});

export const POST = withOwner(async (session, req: Request) => {
  if (!(await isInstanceOwner(session.userId))) {
    return apiError(403, "not_instance_owner", "Solo quien opera esta instancia puede ejecutar operaciones SaaS.");
  }
  const parsed = await parseBody(req, z.union([operationSchema, clearActivitySchema]));
  if (!parsed.ok) return parsed.response;
  const operation = parsed.data;
  if (operation.action === "clear_activity") {
    const email = await operatorEmail(session.userId);
    if (!email) return apiError(401, "operator_not_found", "No se pudo identificar al operador de la instancia.");
    const audit = schema.instanceAdminAudit;
    const deleted = await getDb().transaction(async (tx) => {
      const rows = await tx.delete(audit).where(or(
        ne(audit.action, "organization.enter"),
        lt(audit.createdAt, new Date(Date.now() - ACCESS_LOG_DAYS * 86_400_000))
      )).returning({ id: audit.id });
      await tx.insert(audit).values({
        id: crypto.randomUUID(), actorUserId: session.userId, actorEmail: email,
        action: "activity.clear", metadata: { status: `${rows.length} borrados` },
      });
      return rows.length;
    });
    return Response.json({ ok: true, deleted });
  }
  const [organization] = await getDb().select({ id: schema.organization.id, name: schema.organization.name })
    .from(schema.organization)
    .where(eq(schema.organization.id, operation.organizationId))
    .limit(1);
  if (!organization) return apiError(404, "organization_not_found", "Negocio no encontrado en esta instancia.");
  const actorEmail = await operatorEmail(session.userId);
  if (!actorEmail) return apiError(401, "operator_not_found", "No se pudo identificar al operador de la instancia.");

  if (operation.action === "test_integration") {
    const startedAt = performance.now();
    let result: { status: string; message: string } = { status: "error", message: "La prueba de integración no pudo completarse." };
    try {
      const integration = await getIntegration(organization.id, operation.provider as IntegrationProvider);
      const credentials = integration?.credentials ?? {};
      const text = (key: string) => typeof credentials[key] === "string" ? credentials[key] as string : "";
      result = operation.provider === "meta_ads"
        ? await testMetaAdsConnection({ accessToken: text("accessToken"), adAccountId: text("adAccountId") })
        : operation.provider === "google_ads"
          ? await testGoogleAdsConnection({ customerId: text("customerId"), developerToken: text("developerToken"), clientId: text("clientId"), clientSecret: text("clientSecret"), refreshToken: text("refreshToken") })
          : await testGa4ConnectionState({ propertyId: text("propertyId"), serviceAccountJson: text("serviceAccountJson") });
    } catch {
      result = { status: "error", message: "La prueba de integración no pudo completarse." };
    }
    const durationMs = Number((performance.now() - startedAt).toFixed(2));
    await getDb().insert(schema.instanceAdminAudit).values({
      id: crypto.randomUUID(), actorUserId: session.userId, actorEmail,
      action: "integration.connection.test", targetOrganizationId: organization.id,
      targetOrganizationName: organization.name,
      metadata: { provider: operation.provider, status: result.status, durationMs },
    });
    return Response.json({ ...result, durationMs });
  }

  if (operation.action === "discard_failed_webhook") {
    const discarded = await getDb().transaction(async (tx) => {
      const [event] = await tx.delete(schema.inboundWebhookEvent).where(and(
        eq(schema.inboundWebhookEvent.organizationId, organization.id),
        eq(schema.inboundWebhookEvent.id, operation.eventId),
        eq(schema.inboundWebhookEvent.status, "failed")
      )).returning({ attempts: schema.inboundWebhookEvent.attempts, receivedAt: schema.inboundWebhookEvent.receivedAt });
      if (!event) return false;
      await tx.insert(schema.instanceAdminAudit).values({
        id: crypto.randomUUID(), actorUserId: session.userId, actorEmail,
        action: "inbound_webhook.discard_failed", targetOrganizationId: organization.id,
        targetOrganizationName: organization.name,
        metadata: { eventId: operation.eventId, attempts: event.attempts, receivedAt: event.receivedAt, status: "descartado" },
      });
      return true;
    });
    return discarded
      ? Response.json({ ok: true, status: "discarded" })
      : apiError(409, "webhook_not_failed", "El mensaje ya cambió de estado o ya no existe.");
  }

  if (operation.action !== "reprocess_failed_webhook") {
    if (operation.action !== "cancel_queued_job") {
      return apiError(422, "unsupported_operation", "La operación solicitada no está disponible.");
    }
    const startedAt = performance.now();
    const canceled = await getDb().transaction(async (tx) => {
      const now = new Date();
      if (operation.queue === "turno_ia") {
        const [job] = await tx.update(schema.agentTurn)
          .set({ status: "cancelled", lockedUntil: null, completedAt: now, updatedAt: now })
          .where(and(
            eq(schema.agentTurn.organizationId, organization.id),
            eq(schema.agentTurn.id, operation.jobId),
            eq(schema.agentTurn.status, "queued")
          ))
          .returning({ id: schema.agentTurn.id });
        if (!job) return null;
      } else {
        const [job] = await tx.update(schema.automationExecution)
          .set({ status: "cancelled", error: "Cancelada por el operador de instancia.", updatedAt: now })
          .where(and(
            eq(schema.automationExecution.organizationId, organization.id),
            eq(schema.automationExecution.id, operation.jobId),
            eq(schema.automationExecution.status, "queued")
          ))
          .returning({ id: schema.automationExecution.id });
        if (!job) return null;
      }
      const durationMs = Number((performance.now() - startedAt).toFixed(2));
      await tx.insert(schema.instanceAdminAudit).values({
        id: crypto.randomUUID(), actorUserId: session.userId, actorEmail,
        action: "queue.job.cancel", targetOrganizationId: organization.id,
        targetOrganizationName: organization.name,
        metadata: { queue: operation.queue, jobId: operation.jobId, status: "cancelled", durationMs },
      });
      return { durationMs };
    });
    if (!canceled) {
      await getDb().insert(schema.instanceAdminAudit).values({
        id: crypto.randomUUID(), actorUserId: session.userId, actorEmail,
        action: "queue.job.cancel", targetOrganizationId: organization.id,
        targetOrganizationName: organization.name,
        metadata: { queue: operation.queue, jobId: operation.jobId, status: "not_queued", durationMs: Number((performance.now() - startedAt).toFixed(2)) },
      });
      return apiError(409, "job_not_queued", "La tarea ya cambió de estado o no está disponible para cancelar.");
    }
    return Response.json({ ok: true, status: "cancelled", durationMs: canceled.durationMs });
  }

  const startedAt = performance.now();
  const now = new Date();
  const requeued = await getDb().transaction(async (tx) => {
    const [event] = await tx.select({ id: schema.inboundWebhookEvent.id, attempts: schema.inboundWebhookEvent.attempts })
      .from(schema.inboundWebhookEvent)
      .where(and(
        eq(schema.inboundWebhookEvent.organizationId, organization.id),
        eq(schema.inboundWebhookEvent.id, operation.eventId),
        eq(schema.inboundWebhookEvent.status, "failed")
      ))
      .for("update")
      .limit(1);
    if (!event) return null;
    const [updated] = await tx.update(schema.inboundWebhookEvent)
      .set({ status: "pending", runAt: now, lockedUntil: null, lockToken: null, attempts: 0 })
      .where(and(
        eq(schema.inboundWebhookEvent.id, event.id),
        eq(schema.inboundWebhookEvent.organizationId, organization.id),
        eq(schema.inboundWebhookEvent.status, "failed")
      ))
      .returning({ id: schema.inboundWebhookEvent.id });
    if (!updated) return null;
    const durationMs = Number((performance.now() - startedAt).toFixed(2));
    await tx.insert(schema.instanceAdminAudit).values({
      id: crypto.randomUUID(), actorUserId: session.userId, actorEmail,
      action: "inbound_webhook.reprocess_failed", targetOrganizationId: organization.id,
      targetOrganizationName: organization.name,
      metadata: { eventId: event.id, priorAttempts: event.attempts, durationMs, status: "pending" },
    });
    return { ...updated, durationMs };
  });
  if (!requeued) {
    await getDb().insert(schema.instanceAdminAudit).values({
      id: crypto.randomUUID(), actorUserId: session.userId, actorEmail,
      action: "inbound_webhook.reprocess_failed", targetOrganizationId: organization.id,
      targetOrganizationName: organization.name,
      metadata: { eventId: operation.eventId, status: "not_failed", durationMs: Number((performance.now() - startedAt).toFixed(2)) },
    });
    return apiError(409, "webhook_not_failed", "El webhook ya cambió de estado o no está disponible para reintento.");
  }
  return Response.json({ ok: true, status: "pending", eventId: requeued.id, durationMs: requeued.durationMs });
});
