import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { contactTypeForPipeline } from "@/lib/contact-type-labels";

/** Conexión o transacción, como en el resto del ciclo comercial. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbOrTx = any;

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
