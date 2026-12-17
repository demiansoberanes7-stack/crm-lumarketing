import type { BusinessContext } from "@/lib/tenant/context";
import { getContactForActor } from "./contact-read-service";
import { contactRepository } from "@/modules/contacts/infrastructure/contact-write-repository";
import { findAssignedName } from "@/modules/contacts/infrastructure/contact-query-repository";
import { serializeContact } from "./serialize-contact";

/** Ficha completa (contacto + etapa + lead) para la ruta de detalle. */
export async function getContactDetail(
  ctx: BusinessContext,
  contactId: string
): Promise<{
  contact: ReturnType<typeof serializeContact>;
  stage: { id: string; name: string; position: number; kind: string } | null;
  lead: { id: string } | null;
} | null> {
  const contact = await getContactForActor(ctx, contactId);
  if (!contact) return null;
  const stageRow = await contactRepository.findStage(ctx.organizationId, contactId);
  const assignedName = contact.assignedUserId
    ? await findAssignedName(ctx.organizationId, contact.assignedUserId)
    : null;
  return {
    contact: serializeContact(
      contact,
      stageRow?.stage.name ?? null,
      stageRow?.lead.priority ?? null,
      stageRow?.lead.amountCents ?? null,
      assignedName
    ),
    stage: stageRow
      ? {
          id: stageRow.stage.id,
          name: stageRow.stage.name,
          position: stageRow.stage.position,
          kind: stageRow.stage.kind,
        }
      : null,
    lead: stageRow ? { id: stageRow.lead.id } : null,
  };
}
