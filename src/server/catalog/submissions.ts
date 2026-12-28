import { and, asc, desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { submissionCharacteristics, submissionTitle, type Submission, type SubmissionDto } from "@/lib/property-submission";
import { recordEvent } from "@/server/notifications/events";
import { addProductImage, galleryByProducts, removeProductImageFiles } from "./images";
import { createCatalogProduct, updateCatalogProduct } from "./service";

/** Tope de pendientes: si nadie las revisa, un extraño no puede llenar el disco. */
export const MAX_PENDING = 100;

const S = schema.propertySubmission;
const P = schema.catalogProduct;

export type SubmitResult = { ok: true; duplicate: boolean; rejectedPhotos: number } | { ok: false; code: "full" };

/**
 * Guarda la propiedad que mandó alguien de fuera como ficha en BORRADOR y avisa
 * a administración. Queda a nombre del propietario del negocio: así ningún
 * asesor la ve ni puede publicarla antes de que la aprueben.
 */
export async function submitProperty(organizationId: string, input: Submission, photos: Uint8Array[]): Promise<SubmitResult> {
  const db = getDb();
  const [owner] = await db.select({ userId: schema.member.userId }).from(schema.member)
    .where(scoped(schema.member.organizationId, organizationId, eq(schema.member.role, "owner")))
    .orderBy(asc(schema.member.createdAt)).limit(1);
  if (!owner || (await countPendingSubmissions(organizationId)) >= MAX_PENDING) return { ok: false, code: "full" };

  // La fila va primero: con la misma `requestId`, el segundo envío ya no crea nada.
  const id = newId("propertySubmission");
  const claimed = await db.insert(S).values({
    id, organizationId, requestId: input.requestId,
    senderName: input.name, senderPhone: input.phone, senderEmail: input.email || null,
  }).onConflictDoNothing().returning({ id: S.id });
  if (!claimed.length) return { ok: true, duplicate: true, rejectedPhotos: 0 };

  let productId: string;
  try {
    ({ id: productId } = await createCatalogProduct({
      organizationId,
      assignedUserId: owner.userId,
      name: submissionTitle(input),
      tipo: "inmueble",
      estado: "borrador",
      description: input.description || null,
      caracteristicas: submissionCharacteristics(input),
      price: Math.round(input.price * 100),
      currency: input.currency,
    }));
    await db.update(S).set({ productId }).where(scoped(S.organizationId, organizationId, eq(S.id, id)));
  } catch (error) {
    await db.delete(S).where(scoped(S.organizationId, organizationId, eq(S.id, id)));
    throw error;
  }
  let rejectedPhotos = 0;
  for (const bytes of photos) {
    const saved = await addProductImage({ organizationId, productId, bytes });
    if (!saved.ok) rejectedPhotos++;
  }
  await recordEvent({ organizationId, type: "property.submitted", subject: { type: "property", id: productId }, actorUserId: null, dedupeKey: `propuesta:${id}` });
  return { ok: true, duplicate: false, rejectedPhotos };
}

/** Sigue esperando mientras su ficha sea borrador: publicarla desde Inventario también la resuelve. */
const waiting = and(eq(S.status, "pendiente"), eq(P.estado, "borrador"));

export async function countPendingSubmissions(organizationId: string): Promise<number> {
  const [row] = await getDb().select({ n: sql<number>`count(*)::int` }).from(S)
    .innerJoin(P, and(eq(P.id, S.productId), eq(P.organizationId, organizationId)))
    .where(scoped(S.organizationId, organizationId, waiting));
  return row?.n ?? 0;
}

export async function listSubmissions(organizationId: string): Promise<{ pending: SubmissionDto[]; approved: SubmissionDto[] }> {
  const base = () => getDb().select({
    id: S.id, productId: S.productId, name: S.senderName, phone: S.senderPhone, email: S.senderEmail, createdAt: S.createdAt,
    title: P.name, price: P.price, currency: P.currency, description: P.description, characteristics: P.caracteristicas,
  }).from(S).innerJoin(P, and(eq(P.id, S.productId), eq(P.organizationId, organizationId)));
  const [pending, approved] = await Promise.all([
    base().where(scoped(S.organizationId, organizationId, waiting)).orderBy(asc(S.createdAt)).limit(MAX_PENDING),
    base().where(scoped(S.organizationId, organizationId, sql`(${S.status} = 'aprobada' or (${S.status} = 'pendiente' and ${P.estado} <> 'borrador'))`)).orderBy(desc(S.createdAt)).limit(50),
  ]);
  const ids = pending.map((row) => row.productId!);
  const gallery = ids.length ? await galleryByProducts(organizationId, ids) : {};
  const dto = (status: SubmissionDto["status"]) => (row: (typeof pending)[number]): SubmissionDto => ({
    id: row.id, status, productId: row.productId, title: row.title, priceCents: row.price, currency: row.currency,
    location: [row.characteristics?.Calle, row.characteristics?.Ubicación].filter(Boolean).join(", "), mapsUrl: row.characteristics?._enlaceGoogleMaps ?? null,
    photos: (gallery[row.productId!] ?? []).map((image) => image.url), description: row.description ?? "",
    sender: { name: row.name, phone: row.phone, email: row.email }, createdAt: row.createdAt.toISOString(),
  });
  return { pending: pending.map(dto("pendiente")), approved: approved.map(dto("aprobada")) };
}

/** Aprobar la publica y la deja para todos los asesores; rechazar borra la ficha, sus fotos y los datos de contacto. */
export async function reviewSubmission(organizationId: string, userId: string, id: string, approve: boolean): Promise<boolean> {
  const db = getDb();
  // Quien llega primero la resuelve; el segundo clic, o la otra persona, encuentra que ya no espera.
  const productId = await db.transaction(async (tx) => {
    const [row] = await tx.select({ productId: S.productId }).from(S)
      .innerJoin(P, and(eq(P.id, S.productId), eq(P.organizationId, organizationId)))
      .where(scoped(S.organizationId, organizationId, eq(S.id, id), waiting)).for("update", { of: S }).limit(1);
    if (!row?.productId) return null;
    if (approve) await tx.update(S).set({ status: "aprobada", reviewedBy: userId, reviewedAt: new Date() }).where(scoped(S.organizationId, organizationId, eq(S.id, id)));
    return row.productId;
  });
  if (!productId) return false;
  if (approve) {
    await updateCatalogProduct({ organizationId, actorUserId: userId, productId, estado: "disponible", available: true, assignedUserId: null });
  } else {
    await removeProductImageFiles(organizationId, productId);
    // En cascada se van su solicitud y los datos de quien la mandó.
    await db.delete(P).where(scoped(P.organizationId, organizationId, eq(P.id, productId)));
  }
  return true;
}
