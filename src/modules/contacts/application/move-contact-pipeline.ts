import type { BusinessContext } from "@/lib/tenant/context";
import { ensureContactInPipeline as ensureInPipeline, updateLead } from "@/modules/leads/public";
import { findPrimaryLeadInPipeline } from "@/modules/contacts/infrastructure/contact-query-repository";

/**
 * Movimientos de pipeline que la ficha de contacto dispara. La escritora de
 * `lead` sigue siendo la puerta única de `src/server/leads`; aquí solo se
 * orquesta desde el contexto verificado del contacto (deuda documentada en
 * `tasks.md`: dominio lead ajeno a este módulo).
 */
export async function ensureContactInPipeline(
  ctx: BusinessContext,
  contactId: string,
  pipeline: "clientes" | "prospectos"
): Promise<{ ok: true } | { ok: false; message: string }> {
  return ensureInPipeline({
    organizationId: ctx.organizationId,
    actorUserId: ctx.userId,
    contactId,
    pipeline,
  });
}

export async function moveContactToStage(
  ctx: BusinessContext,
  contactId: string,
  pipeline: "clientes" | "prospectos",
  stageId: string
): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
  const lead = await findPrimaryLeadInPipeline(ctx.organizationId, contactId, pipeline);
  if (!lead) {
    return {
      ok: false,
      code: "no_primary_opportunity",
      message: "El cliente no tiene una oportunidad principal en ese pipeline.",
    };
  }
  const moved = await updateLead({
    organizationId: ctx.organizationId,
    actorUserId: ctx.userId,
    leadId: lead.id,
    stageId,
  });
  if (!moved.ok) {
    return { ok: false, code: moved.code, message: moved.message };
  }
  return { ok: true };
}
