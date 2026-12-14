import { and, asc, eq, isNull } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getBranding } from "@/server/branding";
import { getBusinessSettings } from "@/server/business-settings";
import { listPipelineStages } from "@/server/leads/pipeline";
import { getVisiblePipeline } from "@/server/pipelines";
import { ensureReadSchema } from "@/server/read-schema";
import { isChannelEnabled } from "@/server/channels/enabled";
import type { Channel } from "@/lib/channels";

export const dynamic = "force-dynamic";

/** Datos completos del kanban: etapas ordenadas + tarjetas con su contacto. */
export const GET = withAuth(async (session, req: Request) => {
  await ensureReadSchema();
  const db = getDb();
  const requested = new URL(req.url).searchParams.get("pipeline") ?? "prospectos";
  const pipeline = await getVisiblePipeline(
    session.organizationId,
    session.userId,
    session.role,
    requested
  );
  if (!pipeline) return apiError(404, "pipeline_not_found", "Pipeline no encontrado");
  const key = pipeline.key;

  const stages = await listPipelineStages(session.organizationId, key);

  const leads = await db
    .select({
      lead: schema.lead,
      contact: schema.contact,
      stagePipeline: schema.pipelineStage.pipeline,
      conversationId: schema.conversation.id,
      conversationChannel: schema.conversation.channel,
      conversationLastMessageAt: schema.conversation.lastMessageAt,
      conversationUnreadCount: schema.conversation.unreadCount,
      assignedUserName: schema.user.name,
    })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .innerJoin(schema.pipelineStage, eq(schema.lead.stageId, schema.pipelineStage.id))
    .leftJoin(
      schema.conversation,
      and(
        eq(schema.conversation.contactId, schema.contact.id),
        eq(schema.conversation.isTest, false)
      )
    )
    .leftJoin(schema.member, and(
      eq(schema.member.userId, schema.contact.assignedUserId),
      eq(schema.member.organizationId, session.organizationId)
    ))
    .leftJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(
      and(
        scoped(
          schema.lead.organizationId,
          session.organizationId,
          isNull(schema.lead.archivedAt),
          eq(schema.contact.isDraft, false),
          session.role === "owner" || session.role === "admin"
            ? undefined
            : eq(schema.contact.assignedUserId, session.userId)
        ),
        eq(schema.pipelineStage.pipeline, key)
      )
    )
    .orderBy(asc(schema.lead.position));

  // La moneda del negocio viaja con el tablero: el cliente suma sus columnas y
  // necesita saber cuál es la única sumable, sin adivinarla ni pedirla aparte.
  const [{ currency }, business] = await Promise.all([
    getBranding(session.organizationId),
    getBusinessSettings(session.organizationId),
  ]);

  return Response.json({
    currency,
    availableChannels: [...new Set(leads.map((row) => row.conversationChannel ?? row.contact.channel))]
      .filter((channel) => isChannelEnabled(channel as Channel)),
    ...(session.role === "owner" || session.role === "admin"
      ? { commissionRateBps: business.commissionRateBps }
      : {}),
    stages: stages.map((s) => ({
      id: s.id,
      name: s.name,
      position: s.position,
      kind: s.kind,
      pipeline: s.pipeline,
    })),
    leads: leads.map((r) => ({
      id: r.lead.id,
      stageId: r.lead.stageId,
      pipeline: r.stagePipeline,
      position: r.lead.position,
      lastActivityAt: r.lead.lastActivityAt?.toISOString() ?? null,
      createdAt: r.lead.createdAt.toISOString(),
      amountCents: r.lead.amountCents,
      currency: r.lead.currency,
      priority: r.lead.priority,
      qualifiedAt: r.lead.qualifiedAt?.toISOString() ?? null,
      // Canal del lead: preferimos la conversación real; si no tiene, el canal
      // del contacto (siempre no-null, default whatsapp).
      channel: r.conversationChannel ?? r.contact.channel,
      contact: {
        id: r.contact.id,
        name: r.contact.name,
        phone: r.contact.phone,
        notes: r.contact.notes,
        source: r.contact.source,
        medium: r.contact.medium,
        mediumDetail: r.contact.mediumDetail,
         ficha: (r.contact.ficha as Record<string, unknown> | null) ?? null,
         assignedUserId: r.contact.assignedUserId,
         assignedUserName: r.assignedUserName,
         ...(session.role === "owner" || session.role === "admin"
           ? { commissionRateBps: r.contact.commissionRateBps }
           : {}),
         estimatedCommissionCents: Math.round(
           (r.lead.amountCents ?? 0) * (r.contact.commissionRateBps ?? business.commissionRateBps) / 10_000
         ),
      },
      conversationId: r.conversationId,
      lastMessageAt: r.conversationLastMessageAt?.toISOString() ?? null,
      unreadCount: r.conversationUnreadCount,
    })),
  });
});
