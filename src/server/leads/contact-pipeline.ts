import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { PipelineKey } from "@/lib/pipeline";
import { createLeadForContact } from "@/server/inbox/lead-activity";
import { firstPipelineStage, leadPipeline } from "./pipeline";
import { updateLead } from "./service";

/**
 * Un contacto puede ser cliente o prospecto. Esta puerta mantiene su
 * oportunidad en el pipeline que corresponde: reutiliza la que ya tiene,
 * la mueve a la primera etapa del otro pipeline o la abre si aún no existe.
 */
export async function ensureContactInPipeline(input: {
  organizationId: string;
  actorUserId: string;
  contactId: string;
  pipeline: PipelineKey;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const db = getDb();
  const first = await firstPipelineStage(input.organizationId, input.pipeline);
  if (!first) {
    return { ok: false, message: "El pipeline destino no tiene etapas configuradas." };
  }

  const [row] = await db
    .select({ id: schema.lead.id })
    .from(schema.lead)
    .where(
      and(
        scoped(schema.lead.organizationId, input.organizationId),
        eq(schema.lead.contactId, input.contactId),
        isNull(schema.lead.archivedAt)
      )
    )
    .orderBy(desc(schema.lead.isPrimary), desc(schema.lead.lastActivityAt))
    .limit(1);

  if (!row) {
    const created = await createLeadForContact({
      organizationId: input.organizationId,
      contactId: input.contactId,
      stageId: first.id,
      source: "dueno",
      actorUserId: input.actorUserId,
    });
    return created
      ? { ok: true }
      : { ok: false, message: "No se pudo abrir la oportunidad en el pipeline." };
  }

  const current = await leadPipeline(input.organizationId, row.id);
  if (current === input.pipeline) return { ok: true };

  const moved = await updateLead({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    leadId: row.id,
    stageId: first.id,
    position: 0,
  });
  return moved.ok
    ? { ok: true }
    : { ok: false, message: moved.message };
}
