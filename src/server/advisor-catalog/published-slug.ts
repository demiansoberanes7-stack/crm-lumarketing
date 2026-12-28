import { and, eq, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { resolveShortLink } from "@/server/catalog/short-links";

/**
 * ¿Publicar la web en esta dirección dejaría sin abrir algo que ya se compartió?
 * Las webs y los enlaces cortos de todos los negocios viven en el mismo lugar.
 * El enlace corto del catálogo de la misma persona sí puede volverse su web.
 */
export async function publishedSlugTaken(slug: string, own: { organizationId: string; configId: string; userId: string }): Promise<boolean> {
  const A = schema.advisorLandingAssignment;
  const [web] = await getDb().select({ id: A.id }).from(A)
    .where(and(eq(A.publishedUrlSlug, slug), eq(A.isActive, true), ne(A.configId, own.configId))).limit(1);
  if (web) return true;
  const link = await resolveShortLink(slug);
  return Boolean(link) && !(link!.organizationId === own.organizationId && link!.kind === "catalogo" && link!.targetId === own.userId);
}
