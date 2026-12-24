import { cache } from "react";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/**
 * `organization.metadata` es UN texto JSON que comparten marca, datos de
 * empresa, menú, inventario, chat del sitio y segmentos. Toda escritura pasa
 * por `updateOrganizationMetadata`: leer, cambiar y guardar por separado hacía
 * que dos guardados simultáneos se pisaran en silencio.
 */
export type OrganizationMetadata = Record<string, unknown>;

export function parseOrganizationMetadata(metadata: string | null | undefined): OrganizationMetadata {
  if (!metadata) return {};
  try {
    const parsed = JSON.parse(metadata) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as OrganizationMetadata)
      : {};
  } catch {
    return {};
  }
}

/** Lectura compartida por petición: varias secciones del JSON, una consulta. */
export const readOrganizationMetadata = cache(
  async (organizationId: string): Promise<OrganizationMetadata | null> => {
    const rows = await getDb()
      .select({ metadata: schema.organization.metadata })
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId))
      .limit(1);
    return rows[0] ? parseOrganizationMetadata(rows[0].metadata) : null;
  }
);

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * Cambia una parte del JSON con la fila bloqueada. `change` recibe siempre lo
 * último guardado y modifica solo su sección; lo que devuelva se devuelve.
 */
export async function updateOrganizationMetadata<T>(
  organizationId: string,
  change: (metadata: OrganizationMetadata, tx: Tx) => T | Promise<T>
): Promise<T> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .select({ metadata: schema.organization.metadata })
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId))
      .limit(1)
      // `no key update`: excluye a otro guardado sin frenar las altas de
      // contactos o mensajes, que solo comprueban que la organización exista.
      .for("no key update");
    const metadata = parseOrganizationMetadata(row?.metadata);
    // Un JSON ilegible se leía como vacío y el siguiente guardado borraba todo.
    if (row?.metadata && Object.keys(metadata).length === 0 && !/^\s*(\{\s*\}|null)\s*$/.test(row.metadata)) {
      throw new Error("La configuración guardada del negocio no se puede leer; no se sobrescribió.");
    }
    const result = await change(metadata, tx);
    await tx
      .update(schema.organization)
      .set({ metadata: JSON.stringify(metadata) })
      .where(eq(schema.organization.id, organizationId));
    return result;
  });
}
