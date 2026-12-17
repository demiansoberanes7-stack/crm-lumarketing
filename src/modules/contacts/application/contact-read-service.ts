import { authorizeContact } from "@/lib/auth/resource-access";
import type { BusinessContext } from "@/lib/tenant/context";
import {
  findContactById,
  type ContactRecord,
} from "@/modules/contacts/infrastructure/contact-read-repository";

/**
 * Caso de uso de lectura: resuelve la empresa desde `BusinessContext`, aplica
 * el permiso centralizado y solo devuelve la ficha si el actor puede verla.
 *
 * Un contacto ajeno o de otra empresa devuelve `null` para que la ruta
 * conserve su 404 sin filtrar existencia.
 */
export async function getContactForActor(
  ctx: BusinessContext,
  contactId: string
): Promise<ContactRecord | null> {
  const contact = await findContactById(ctx.organizationId, contactId);
  if (!contact) return null;
  const access = authorizeContact(ctx, "read", {
    organizationId: contact.organizationId,
    assignedUserId: contact.assignedUserId,
    createdBy: contact.createdBy,
  });
  return access.allowed ? contact : null;
}
