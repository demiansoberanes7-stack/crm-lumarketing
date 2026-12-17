import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getVisiblePipeline } from "@/modules/leads/public";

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

  const [stages, quotesRow] = await Promise.all([
    db
      .select({ id: schema.pipelineStage.id, kind: schema.pipelineStage.kind })
      .from(schema.pipelineStage)
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          organizationId,
          eq(schema.pipelineStage.pipeline, pipeline.key)
        )
      ),
    db
      .select({ value: count() })
      .from(schema.quote)
      .where(scoped(
        schema.quote.organizationId,
        organizationId,
        session.role === "owner" || session.role === "admin"
          ? undefined
          : eq(schema.quote.createdBy, session.userId)
      )),
  ]);

  const stageIds = stages.map((stage) => stage.id);
  const wonStageIds = stages
    .filter((stage) => stage.kind === "won")
    .map((stage) => stage.id);

  let leads = 0;
  let won = 0;
  if (stageIds.length > 0) {
    const [leadsRow, wonRow] = await Promise.all([
      db
        .select({ value: count() })
        .from(schema.lead)
        .innerJoin(schema.contact, eq(schema.contact.id, schema.lead.contactId))
        .where(
          and(
            scoped(
              schema.lead.organizationId,
              organizationId,
              isNull(schema.lead.archivedAt),
              inArray(schema.lead.stageId, stageIds)
            ),
            session.role === "owner" || session.role === "admin"
              ? undefined
              : eq(schema.contact.assignedUserId, session.userId)
          )
        ),
      wonStageIds.length > 0
        ? db
            .select({ value: count() })
            .from(schema.lead)
            .innerJoin(schema.contact, eq(schema.contact.id, schema.lead.contactId))
            .where(
              and(
                scoped(
                  schema.lead.organizationId,
                  organizationId,
                  isNull(schema.lead.archivedAt),
                  inArray(schema.lead.stageId, wonStageIds)
                ),
                session.role === "owner" || session.role === "admin"
                  ? undefined
                  : eq(schema.contact.assignedUserId, session.userId)
              )
            )
        : Promise.resolve([]),
    ]);
    leads = leadsRow[0]?.value ?? 0;
    won = wonRow[0]?.value ?? 0;
  }

  const quotes = quotesRow[0]?.value ?? 0;
  return Response.json({
    pipeline: pipeline.key,
    leads,
    quotes,
    won,
    conversionRate: leads > 0 ? Math.round((won / leads) * 1000) / 10 : 0,
  });
});
