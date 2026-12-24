/**
 * En los formularios se elige a una persona o empresa sin importar si vive en
 * Contactos o en Proveedores. Viaja un solo id; su prefijo (`lib/db/ids`) dice
 * a qué columna va.
 */
export const isSupplierId = (id: string | null | undefined): id is string => id?.startsWith("sup_") ?? false;

/** Reparte el id elegido entre las dos columnas; la otra se manda en null para vaciarla. */
export function partyFields(id: string | null): { contactId: string | null; supplierId: string | null } {
  return isSupplierId(id) ? { contactId: null, supplierId: id } : { contactId: id, supplierId: null };
}

/** El id a mostrar en el buscador a partir de una fila guardada. */
export const partyId = (row: { contactId: string | null; supplierId?: string | null }): string | null =>
  row.contactId ?? row.supplierId ?? null;
