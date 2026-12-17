import type { BusinessContext } from "@/lib/tenant/context";
import { contactEffects } from "@/modules/contacts/infrastructure/contact-effects";
import { contactRepository } from "@/modules/contacts/infrastructure/contact-write-repository";

export type DeleteContactResult =
  | { ok: true; deleted: true }
  | { ok: false; code: "not_found"; message: string };

export async function deleteContact(
  ctx: BusinessContext,
  contactId: string
): Promise<DeleteContactResult> {
  const contact = await contactRepository.findById(ctx.organizationId, contactId);
  if (!contact) {
    return { ok: false, code: "not_found", message: "Contacto no encontrado" };
  }

  await contactRepository.deleteById(ctx.organizationId, contactId);

  await contactEffects.audit({
    organizationId: ctx.organizationId,
    actorUserId: ctx.userId || null,
    action: "contact.deleted",
    resourceId: contactId,
    metadata: { archivedBeforeDelete: Boolean(contact.archivedAt) },
  });

  return { ok: true, deleted: true };
}
