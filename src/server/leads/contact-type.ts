import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { ContactType } from "@/lib/contact-type-labels";

/** Conexión o transacción, como en el resto del ciclo comercial. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbOrTx = any;

/** Cada tipo de contacto tiene su pipeline de sistema; los propios no cambian el tipo. */
export function contactTypeForPipeline(pipeline: string | null | undefined): ContactType | null {
  if (pipeline === "clientes") return "cliente";
  if (pipeline === "prospectos") return "prospecto";
  return null;
}

export const pipelineForContactType = (type: ContactType) =>
  type === "cliente" ? ("clientes" as const) : ("prospectos" as const);

/**
 * La etiqueta de tipo sigue al pipeline de la oportunidad principal. No dice si
 * la persona ya es cliente: eso es `customer_since` y nunca se toca aquí.
 */
export async function syncContactType(
  db: DbOrTx,
  input: { organizationId: string; contactId: string; pipeline: string | null | undefined }
): Promise<void> {
  const contactType = contactTypeForPipeline(input.pipeline);
  if (!contactType) return;
  await db
    .update(schema.contact)
    .set({ contactType })
    .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId)));
}
