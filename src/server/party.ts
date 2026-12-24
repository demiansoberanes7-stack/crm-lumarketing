import { sql } from "drizzle-orm";
import { apiError } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { contactExists } from "@/server/auth/advisor-scope";
import { getSupplierById } from "@/server/suppliers";

/** Nombre del contacto o del proveedor; la consulta debe unir ambas tablas. */
export const partyName = () => sql<string | null>`coalesce(${schema.contact.name}, ${schema.supplier.name})`;

/**
 * Valida a quién se vincula un registro. Los proveedores son del negocio y los
 * ve todo el equipo; los contactos respetan la cartera de cada asesor.
 */
export async function partyError(
  session: SessionContext,
  party: { contactId?: string | null; supplierId?: string | null }
): Promise<Response | null> {
  if (party.contactId && party.supplierId) {
    return apiError(422, "invalid_party", "Elige un contacto o un proveedor, no los dos.");
  }
  if (party.contactId && !(await contactExists(session, party.contactId))) {
    return apiError(422, "invalid_contact", "El cliente no existe o no está asignado a ti.");
  }
  if (party.supplierId && !(await getSupplierById(session.organizationId, party.supplierId))) {
    return apiError(422, "invalid_supplier", "El proveedor ya no existe.");
  }
  return null;
}
