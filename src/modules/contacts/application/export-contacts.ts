import type { BusinessContext } from "@/lib/tenant/context";
import {
  listForExport,
  type ContactExportFilters,
} from "@/modules/contacts/infrastructure/contact-query-repository";

export type { ContactExportFilters } from "@/modules/contacts/infrastructure/contact-query-repository";

/** Fila del CSV de exportación (11 columnas, orden contractual). */
export type ExportedContactRow = {
  nombre: string;
  telefono: string;
  notas: string;
  etapa: string;
  fuente: string;
  producto_compra: string;
  fecha_compra: string;
  monto_compra: string;
  medio: string;
  archivado: string;
  creado: string;
};

/** Exportación de contactos: la consulta vive en el repositorio del módulo. */
export async function exportContacts(
  ctx: BusinessContext,
  filters: ContactExportFilters
): Promise<ExportedContactRow[]> {
  const { contacts, stageByContact } = await listForExport(ctx.organizationId, filters);
  return contacts
    .filter((c) => {
      if (!filters.includeArchived && c.archivedAt) return false;
      if (filters.stage && stageByContact.get(c.id) !== filters.stage) return false;
      if (filters.q) {
        const ql = filters.q.toLowerCase();
        const nameMatch = c.name.toLowerCase().includes(ql);
        const phoneMatch = c.phone?.includes(filters.q) ?? false;
        if (!nameMatch && !phoneMatch) return false;
      }
      return true;
    })
    .map((c) => ({
      nombre: c.name,
      telefono: c.phone ?? "",
      notas: c.notes ?? "",
      etapa: stageByContact.get(c.id) ?? "",
      fuente: c.source ?? "",
      producto_compra: c.purchaseProduct ?? "",
      fecha_compra: c.purchaseDate?.toISOString().slice(0, 10) ?? "",
      monto_compra: c.purchaseAmountCents != null ? (c.purchaseAmountCents / 100).toFixed(2) : "",
      medio: c.medium ?? "",
      archivado: c.archivedAt ? "si" : "no",
      creado: c.createdAt.toISOString().slice(0, 10),
    }));
}
