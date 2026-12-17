import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getContactById } from "@/modules/contacts/public";
import { createLeadForContact } from "@/server/inbox/lead-activity";
import { firstPipelineStage } from "@/modules/leads/public";
import { updateLead } from "@/modules/leads/public";
import { getVisiblePipeline } from "@/modules/leads/public";
import { canAccessAssignedRecord } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  contactId: z.string().min(1),
  stageId: z.string().min(1).optional(),
  amountCents: z.number().int().min(0).max(1_000_000_000_00).nullable().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const requested = new URL(req.url).searchParams.get("pipeline");
  let pipeline = requested
    ? await getVisiblePipeline(
        session.organizationId,
        session.userId,
        session.role,
        requested
      )
    : null;
  if (requested && !pipeline) {
    return apiError(404, "pipeline_not_found", "Pipeline no encontrado");
  }

  const contact = await getContactById(session.organizationId, body.data.contactId);
  if (!contact) {
    return apiError(422, "invalid_contact", "El contacto no existe en esta organización.");
  }
  if (!canAccessAssignedRecord(session.role, session.userId, contact.assignedUserId, contact.createdBy)) {
    return apiError(404, "invalid_contact", "El contacto no existe en esta organización.");
  }

  let stageId = body.data.stageId;
  if (stageId) {
    const db = getDb();
    const [stage] = await db
      .select({
        id: schema.pipelineStage.id,
        kind: schema.pipelineStage.kind,
        pipeline: schema.pipelineStage.pipeline,
      })
      .from(schema.pipelineStage)
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          session.organizationId,
          eq(schema.pipelineStage.id, stageId)
        )
      )
      .limit(1);
    if (!pipeline && stage) {
      // Compatibilidad con clientes antiguos: la etapa es la fuente de verdad
      // del pipeline, siempre que ese pipeline sea visible para la sesión.
      pipeline = await getVisiblePipeline(
        session.organizationId,
        session.userId,
        session.role,
        stage.pipeline
      );
    }
    if (
      !pipeline ||
      !stage ||
      (stage.kind !== "open" && stage.kind !== "qualified") ||
      stage.pipeline !== pipeline.key
    ) {
      return apiError(422, "invalid_stage", "La etapa no existe o no admite prospectos nuevos.");
    }
  } else {
    pipeline ??= await getVisiblePipeline(
      session.organizationId,
      session.userId,
      session.role,
      "prospectos"
    );
    if (!pipeline) return apiError(404, "pipeline_not_found", "Pipeline no encontrado");
  }

  if (!pipeline) return apiError(404, "pipeline_not_found", "Pipeline no encontrado");

  if (!stageId && pipeline.key !== "prospectos") {
    // `createLeadForContact` siembra en `prospectos` cuando no recibe etapa:
    // para cualquier otro pipeline elegimos explícitamente su primera etapa.
    const first = await firstPipelineStage(session.organizationId, pipeline.key);
    if (!first) {
      return apiError(422, "no_open_stages", "El pipeline destino no tiene etapas.");
    }
    stageId = first.id;
  }

  const created = await createLeadForContact({
    organizationId: session.organizationId,
    contactId: body.data.contactId,
    stageId,
    ...(pipeline.isSystem ? {} : { pipelineKey: pipeline.key }),
    source: "dueno",
    actorUserId: session.userId,
    preventDuplicate: true,
  });
  if (created && "blocked" in created) {
    if (created.reason === "duplicate_active") {
      return apiError(409, "lead_exists", "Este cliente ya tiene una oportunidad en ese pipeline.");
    }
    return apiError(
      409,
      "contact_pipeline_conflict",
      "Este contacto ya está asignado a otro pipeline personalizado. Prospectos y Clientes sí pueden compartirlo."
    );
  }
  if (!created) {
    return apiError(422, "no_open_stages", "No hay etapas abiertas para crear el prospecto.");
  }

  if (body.data.amountCents != null) {
    const updated = await updateLead({
      organizationId: session.organizationId,
      actorUserId: session.userId,
      leadId: created.id,
      amountCents: body.data.amountCents,
    });
    if (!updated.ok) {
      return apiError(500, "amount_update_failed", updated.message);
    }
    return Response.json({ lead: updated.lead }, { status: 201 });
  }

  return Response.json({ lead: { id: created.id, stageId: created.stageId } }, { status: 201 });
});
