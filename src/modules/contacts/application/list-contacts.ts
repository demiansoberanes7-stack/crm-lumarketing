import type { BusinessContext } from "@/lib/tenant/context";
import {
  searchContacts,
  type ContactListFilters,
} from "@/modules/contacts/infrastructure/contact-query-repository";
import { serializeContact } from "./serialize-contact";

export type { ContactListFilters } from "@/modules/contacts/infrastructure/contact-query-repository";

/** Alcance de lectura ya resuelto por la capa de presentación. */
export type ContactReadScope =
  | { mode: "all" }
  | { mode: "assigned"; userId: string }
  | { mode: "denied" };

/** Listado de contactos: consulta acotada al tenant + serialización completa. */
export async function listContacts(
  ctx: BusinessContext,
  filters: Omit<ContactListFilters, "readScope">,
  readScope: ContactReadScope
): Promise<ReturnType<typeof serializeContact>[]> {
  if (readScope.mode === "denied") return [];
  const result = await searchContacts(ctx.organizationId, { ...filters, readScope });
  return result.contacts.map((c) =>
    serializeContact(
      c,
      result.stageByContact.get(c.id) ?? null,
      result.priorityByContact.get(c.id) ?? null,
      result.amountByContact.get(c.id) ?? null,
      c.assignedUserId ? result.assignedNames.get(c.assignedUserId) ?? null : null
    )
  );
}
