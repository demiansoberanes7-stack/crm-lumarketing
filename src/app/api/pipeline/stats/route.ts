import { and, count, eq, isNull, sql } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getVisiblePipeline } from "@/server/pipelines";

export const dynamic = "force-dynamic";

/**
 * Métricas del embudo que pinta el Marketing Hub (Leads · Cotizados · Ganados).
 *
 * El Hub pedía `/api/pipeline/stats` y la ruta no existía: la tarjeta de
 * "Conversión del Pipeline" se quedaba girando para siempre. Ganados = leads
 * en etapas `kind = won`; cotizados = cotizaciones del negocio (una misma
 * persona puede tener varias, y la cotización no tiene columna de pipeline),
 * por eso no son subconjuntos del total de leads. Leads y ganados sí se
 * cuentan solo dentro del pipeline resuelto, para no filtrar cifras de otro.
 */
export const GET = withAuth(async (session, req: Request) => {
  const requested = new URL(req.url).searchParams.get("pipeline") ?? "prospectos";
  const pipeline = await getVisiblePipeline(
    session.organizationId,
    session.userId,
    session.role,
    requested
  );
  if (!pipeline) return apiError(404, "pipeline_not_found", "Pipeline no encontrado");

  const db = getDb();
  const organizationId = session.organizationId;

  const manager = session.role === "owner" || session.role === "admin";
  // Una lectura para todos los leads y otra para las cotizaciones, a la vez.
  const [[totals], quotesRow] = await Promise.all([
    db
      .select({ leads: count(), won: sql<number>`count(*) filter (where ${schema.pipelineStage.kind} = 'won')`.mapWith(Number) })
      .from(schema.lead)
      .innerJoin(schema.contact, eq(schema.contact.id, schema.lead.contactId))
      .innerJoin(schema.pipelineStage, and(eq(schema.pipelineStage.id, schema.lead.stageId), eq(schema.pipelineStage.organizationId, organizationId), eq(schema.pipelineStage.pipeline, pipeline.key)))
      .where(scoped(schema.lead.organizationId, organizationId, isNull(schema.lead.archivedAt), manager ? undefined : eq(schema.contact.assignedUserId, session.userId))),
    db
      .select({ value: count() })
      .from(schema.quote)
      .where(scoped(schema.quote.organizationId, organizationId, manager ? undefined : eq(schema.quote.createdBy, session.userId))),
  ]);
  const leads = totals?.leads ?? 0;
  const won = totals?.won ?? 0;

  const quotes = quotesRow[0]?.value ?? 0;
  return Response.json({
    pipeline: pipeline.key,
    leads,
    quotes,
    won,
    conversionRate: leads > 0 ? Math.round((won / leads) * 1000) / 10 : 0,
  });
});
