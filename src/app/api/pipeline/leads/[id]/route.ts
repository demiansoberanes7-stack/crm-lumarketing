import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { canAccessAssignedRecord } from "@/lib/auth/team-roles";
import { authorizeManagerRole } from "@/lib/auth/resource-access";
import { firstPipelineStage, leadPipeline } from "@/modules/leads/public";
import { archiveLeadFromPipeline, updateLead } from "@/modules/leads/public";
import { getVisiblePipeline } from "@/modules/leads/public";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  /**
   * Opcionales desde que el lead tiene monto: capturar dinero es un gesto
   * distinto de mover la tarjeta, y exigir la etapa para guardar un importe
   * obligaría al cliente a reenviar dónde estaba —con el riesgo de moverlo sin
   * querer si el tablero venía desfasado—. Sin `stageId` no se mueve nada.
   */
  stageId: z.string().min(1).optional(),
  position: z.number().int().min(0).optional(),
  /**
   * Obligatorio al ENTRAR a una etapa perdida. No se valida aquí sino en la
   * puerta: la regla es del dominio, no de esta ruta, y hay más caminos que
   * mueven tarjetas.
   */
  lossReason: z
    .enum([
      "precio",
      "no_es_perfil",
      "sin_presupuesto",
      "eligio_otro",
      "nunca_contesto",
      "otro",
    ])
    .optional(),
  lossNote: z.string().max(500).optional(),
  /**
   * Monto en centavos enteros. `null` explícito lo borra; ausente lo deja como
   * estaba — capturar el monto y mover la tarjeta son dos gestos distintos y
   * uno no debe pisar al otro.
   */
  amountCents: z.number().int().min(0).max(1_000_000_000_00).nullable().optional(),
  currency: z.string().length(3).nullable().optional(),
  /** `null` explícito la quita; ausente la deja como estaba. */
  priority: z.enum(["alta", "media", "baja"]).nullable().optional(),
  /** Mueve la tarjeta a otro pipeline visible; se coloca en su primera etapa. */
  pipeline: z.string().min(1).optional(),
});

export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const currentPipeline = await leadPipeline(session.organizationId, id);
  if (body.data.pipeline && body.data.pipeline !== currentPipeline) {
    const moveAccess = authorizeManagerRole(session.role, "Solo administración puede mover oportunidades entre pipelines.");
    if (!moveAccess.allowed) return apiError(403, "forbidden", moveAccess.message);
  }
  const [record] = await getDb()
    .select({ assignedUserId: schema.contact.assignedUserId, createdBy: schema.contact.createdBy })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.lead.contactId))
    .where(and(
      scoped(schema.lead.organizationId, session.organizationId, eq(schema.lead.id, id), isNull(schema.lead.archivedAt)),
      eq(schema.contact.organizationId, session.organizationId)
    ))
    .limit(1);
  if (!record || !canAccessAssignedRecord(session.role, session.userId, record.assignedUserId, record.createdBy)) {
    return apiError(404, "not_found", "Oportunidad no encontrada");
  }
  let stageId = body.data.stageId;
  let position = body.data.position;
  if (body.data.pipeline && body.data.pipeline !== currentPipeline) {
    const target = await getVisiblePipeline(
      session.organizationId,
      session.userId,
      session.role,
      body.data.pipeline
    );
    if (!target) {
      return apiError(404, "pipeline_not_found", "Pipeline destino no encontrado.");
    }
    const first = await firstPipelineStage(session.organizationId, target.key);
    if (!first) {
      return apiError(422, "no_open_stages", "El pipeline destino no tiene etapas.");
    }
    stageId = first.id;
    position = 0;
  }

  // Misma fuente que el MCP: mover, capturar monto y cambiar prioridad viven
  // en un solo lugar (server/leads/service.ts).
  const result = await updateLead({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    leadId: id,
    stageId,
    position,
    lossReason: body.data.lossReason ?? null,
    lossNote: body.data.lossNote ?? null,
    amountCents: body.data.amountCents,
    currency: body.data.currency,
    priority: body.data.priority,
  });

  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "contact_pipeline_conflict" ? 409 : 422;
    return apiError(status, result.code, result.message);
  }
  return Response.json({ lead: result.lead });
});

/** Quitar del kanban conserva el cliente y el historial del lead. */
export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const archiveAccess = authorizeManagerRole(session.role, "Solo administración puede quitar oportunidades del pipeline.");
  if (!archiveAccess.allowed) {
    return apiError(403, "forbidden", archiveAccess.message);
  }
  const result = await archiveLeadFromPipeline({
    organizationId: session.organizationId,
    leadId: id,
  });
  if (!result.ok) return apiError(404, "not_found", "Oportunidad no encontrada");
  return Response.json({ archived: true });
});
