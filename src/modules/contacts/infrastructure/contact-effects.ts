import { createLeadForContact } from "@/server/inbox/lead-activity";
import { firstPipelineStage } from "@/modules/leads/public";
import { validateProjectMember } from "@/server/projects/members";
import { publishWebhook } from "@/server/webhooks/dispatcher";
import { recordAuditEvent } from "@/server/audit/service";
import { upsertFicha } from "@/server/bot/ficha";
import type { ContactEffects } from "@/modules/contacts/domain/ports";

/**
 * Adaptadores a los servicios legacy de `src/server`. Concentran aquí los
 * efectos externos (lead, webhook, ficha, auditoría, membresía) para que
 * `application/` solo conozca el puerto `ContactEffects`.
 */
export const contactEffects: ContactEffects = {
  async createLead(input) {
    return createLeadForContact(input);
  },

  async firstStage(organizationId, pipeline) {
    const stage = await firstPipelineStage(organizationId, pipeline);
    return stage ? { id: stage.id } : null;
  },

  async validateMember(organizationId, userId) {
    await validateProjectMember(organizationId, userId);
  },

  publishContactCreated(organizationId, payload) {
    publishWebhook(organizationId, "contact.created", payload);
  },

  async audit(input) {
    await recordAuditEvent({
      organizationId: input.organizationId,
      actor: { userId: input.actorUserId },
      action: input.action,
      resourceType: "contact",
      resourceId: input.resourceId,
      metadata: input.metadata,
    });
  },

  async upsertFicha(input) {
    const result = await upsertFicha(input);
    return Boolean(result);
  },
};
