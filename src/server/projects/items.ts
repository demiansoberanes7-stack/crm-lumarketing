import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { createItemSchema, updateItemSchema } from "@/lib/project-contract";
import { ProjectError } from "./errors";

/** Productos / servicios del expediente, en el orden en que se imprimen. */
export async function listItems(organizationId: string, projectId: string) {
  return getDb()
    .select()
    .from(schema.projectItem)
    .where(
      scoped(
        schema.projectItem.organizationId,
        organizationId,
        eq(schema.projectItem.projectId, projectId)
      )
    )
    .orderBy(asc(schema.projectItem.position), asc(schema.projectItem.createdAt));
}

export async function createItem(
  organizationId: string,
  projectId: string,
  input: z.infer<typeof createItemSchema>
) {
  const product = input.productId
    ? (await getDb()
      .select({ id: schema.catalogProduct.id, name: schema.catalogProduct.name, shortDescription: schema.catalogProduct.shortDescription, description: schema.catalogProduct.description, tipo: schema.catalogProduct.tipo, price: schema.catalogProduct.price, currency: schema.catalogProduct.currency, stock: schema.catalogProduct.stock, available: schema.catalogProduct.available })
      .from(schema.catalogProduct)
      .where(and(
        scoped(schema.catalogProduct.organizationId, organizationId),
        eq(schema.catalogProduct.id, input.productId)
      ))
      .limit(1))[0]
    : null;
  if (input.productId && (!product || !product.available || (product.tipo === "producto" && product.stock !== null && product.stock <= 0))) {
    throw new ProjectError(422, "El producto o propiedad ya no está disponible en el inventario");
  }
  // La partida del inventario usa el nombre de su ficha, mida lo que mida.
  const tooLong = textOverLimit([
    { label: "El nombre de la partida", value: product ? null : input.name, max: PDF_TEXT_LIMITS.itemName },
    { label: "La descripción", value: input.description, max: PDF_TEXT_LIMITS.itemDescription },
  ]);
  if (tooLong) throw new ProjectError(422, tooLong);
  const id = newId("projectItem");
  // `position` al final: la sección del PDF es una lista, no un catálogo con
  // orden importado.
  const [last] = await getDb()
    .select({ position: schema.projectItem.position })
    .from(schema.projectItem)
    .where(
      scoped(
        schema.projectItem.organizationId,
        organizationId,
        eq(schema.projectItem.projectId, projectId)
      )
    )
    .orderBy(asc(schema.projectItem.position))
    .limit(1);
  await getDb().insert(schema.projectItem).values({
    id,
    organizationId,
    projectId,
    productId: product?.id ?? null,
    name: product?.name ?? input.name,
    description: input.description ?? product?.shortDescription ?? product?.description ?? null,
    quantity: input.quantity,
    unitPrice: product?.price ?? input.unitPrice,
    currency: product?.currency ?? input.currency ?? "MXN",
    position: (last?.position ?? -1) + 1,
  });
  return id;
}

export async function updateItem(
  organizationId: string,
  projectId: string,
  itemId: string,
  input: z.infer<typeof updateItemSchema>
) {
  const saved = (await listItems(organizationId, projectId)).find((row) => row.id === itemId);
  const tooLong = textOverLimit([
    { label: "El nombre de la partida", value: input.name, max: PDF_TEXT_LIMITS.itemName, previous: saved?.name },
    { label: "La descripción", value: input.description, max: PDF_TEXT_LIMITS.itemDescription, previous: saved?.description },
  ]);
  if (tooLong) throw new ProjectError(422, tooLong);
  const [item] = await getDb()
    .update(schema.projectItem)
    .set({ ...input, updatedAt: new Date() })
    .where(
      scoped(
        schema.projectItem.organizationId,
        organizationId,
        eq(schema.projectItem.projectId, projectId),
        eq(schema.projectItem.id, itemId)
      )
    )
    .returning();
  if (!item) throw new ProjectError(404, "Partida no encontrada en este proyecto");
  return item;
}

export async function deleteItem(
  organizationId: string,
  projectId: string,
  itemId: string
) {
  const deleted = await getDb()
    .delete(schema.projectItem)
    .where(
      scoped(
        schema.projectItem.organizationId,
        organizationId,
        eq(schema.projectItem.projectId, projectId),
        eq(schema.projectItem.id, itemId)
      )
    )
    .returning({ id: schema.projectItem.id });
  if (!deleted.length) throw new ProjectError(404, "Partida no encontrada en este proyecto");
}
