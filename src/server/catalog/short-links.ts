import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { SHORT_SLUG, slugCandidates } from "@/lib/short-link";
import { resolveAdvisorLandingByPublishedSlug } from "@/server/advisor-catalog/landing";

const S = schema.shortLink;
type Kind = "catalogo" | "ficha";

async function create(organizationId: string, kind: Kind, targetId: string, names: string[]): Promise<string> {
  const mine = () => getDb().select({ slug: S.slug }).from(S).where(scoped(S.organizationId, organizationId, and(eq(S.kind, kind), eq(S.targetId, targetId)))).limit(1);
  for (const slug of slugCandidates(names)) {
    // La web de un asesor vive en el mismo lugar: la suya se respeta.
    if (await resolveAdvisorLandingByPublishedSlug(slug)) continue;
    const added = await getDb().insert(S).values({ slug, organizationId, kind, targetId }).onConflictDoNothing().returning({ slug: S.slug });
    if (added[0]) return added[0].slug;
    // Chocó el nombre, o alguien más lo creó a la vez.
    const [existing] = await mine();
    if (existing) return existing.slug;
  }
  throw new Error("No se pudo crear el enlace corto");
}

/** Un enlace por registro, creado la primera vez. No cambia aunque cambie el nombre: ya se compartió. */
async function linksFor(organizationId: string, kind: Kind, targets: { id: string; names: string[] }[]): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  if (targets.length === 0) return links;
  const known = await getDb().select({ id: S.targetId, slug: S.slug }).from(S)
    .where(scoped(S.organizationId, organizationId, and(eq(S.kind, kind), inArray(S.targetId, targets.map((item) => item.id)))));
  for (const row of known) links.set(row.id, row.slug);
  for (const { id, names } of targets) if (!links.has(id)) links.set(id, await create(organizationId, kind, id, names));
  return links;
}

/** `/casa-en-venta-camino-verde` para cada propiedad o producto publicado. */
export async function itemShortPaths(organizationId: string, items: { id: string; title: string }[]): Promise<Map<string, string>> {
  const links = await linksFor(organizationId, "ficha", items.map((item) => ({ id: item.id, names: [item.title] })));
  return new Map([...links].map(([id, slug]) => [id, `/${slug}`]));
}

/** El catálogo del negocio (`userId` vacío) o el de una persona: `/arveo`, `/axel`. */
export async function catalogShortPath(organizationId: string, business: string, person?: { userId: string; name: string }): Promise<string> {
  const names = person ? [person.name.trim().split(/\s+/)[0] ?? "", person.name, `${person.name} ${business}`] : [business];
  return `/${(await linksFor(organizationId, "catalogo", [{ id: person?.userId ?? "", names }])).values().next().value!}`;
}

export async function resolveShortLink(slug: string): Promise<{ organizationId: string; kind: Kind; targetId: string } | null> {
  if (!SHORT_SLUG.test(slug) || slug.length > 80) return null;
  // La dirección es única en toda la instancia; el negocio sale de ella.
  const [row] = await getDb().select({ organizationId: S.organizationId, kind: S.kind, targetId: S.targetId }).from(S).where(eq(S.slug, slug)).limit(1);
  return row ?? null;
}
