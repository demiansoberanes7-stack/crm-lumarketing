import { and, asc, eq, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getBranding } from "@/server/branding";

export const dynamic = "force-dynamic";

/** Datos completos del kanban: etapas ordenadas + tarjetas con su contacto. */
export const GET = withAuth(async (session) => {
  const db = getDb();

  const stages = await db
    .select()
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, session.organizationId))
    .orderBy(asc(schema.pipelineStage.position));

  const leads = await db
    .select({
      lead: schema.lead,
      contact: schema.contact,
      conversationId: schema.conversation.id,
      conversationChannel: schema.conversation.channel,
      conversationLastMessageAt: schema.conversation.lastMessageAt,
      conversationUnreadCount: schema.conversation.unreadCount,
    })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .leftJoin(
      schema.conversation,
      and(
        eq(schema.conversation.contactId, schema.contact.id),
        eq(schema.conversation.isTest, false)
      )
    )
    .where(
      scoped(
        schema.lead.organizationId,
        session.organizationId,
        isNull(schema.lead.archivedAt)
      )
    )
    .orderBy(asc(schema.lead.position));

  // La moneda del negocio viaja con el tablero: el cliente suma sus columnas y
  // necesita saber cuál es la única sumable, sin adivinarla ni pedirla aparte.
  const { currency } = await getBranding(session.organizationId);

  return Response.json({
    currency,
    stages: stages.map((s) => ({
      id: s.id,
      name: s.name,
      position: s.position,
      kind: s.kind,
    })),
    leads: leads.map((r) => ({
      id: r.lead.id,
      stageId: r.lead.stageId,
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
      },
      conversationId: r.conversationId,
      lastMessageAt: r.conversationLastMessageAt?.toISOString() ?? null,
      unreadCount: r.conversationUnreadCount,
    })),
  });
});
