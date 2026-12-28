import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { advisorCodeOf, assignedCodes } from "@/server/catalog/landing-metrics";
import { resolveShortLink } from "@/server/catalog/short-links";
import InventoryLandingPage, { generateMetadata as catalogMetadata } from "./page";
import InventoryItemPage, { generateMetadata as itemMetadata } from "./[id]/page";

type Search = Record<string, string | string[] | undefined>;
type Props = { slug: string; search: Search; /** La dirección con la que se abrió. */ path: string };

/** Dirección corta del catálogo o de una propiedad: la misma página pública, sin la dirección larga. */
const shortPage = cache(async (name: string) => {
  const link = await resolveShortLink(name);
  if (!link || link.organizationId === name) return null;
  const { organizationId: slug, targetId } = link;
  // Una propiedad se abre con su asesor asignado, aunque el enlace venga reenviado sin su clave.
  if (link.kind === "ficha") return { item: { slug, id: targetId }, code: (await assignedCodes(slug, [targetId])).get(targetId) ?? null };
  return { item: null, slug, code: targetId ? await advisorCodeOf(slug, targetId) : null };
});

export async function hasShortLanding(name: string): Promise<boolean> {
  return (await shortPage(name)) !== null;
}

export async function shortLandingMetadata({ slug, search, path }: Props): Promise<Metadata> {
  const short = await shortPage(slug);
  if (!short) return { title: { absolute: "Inventario no disponible" }, robots: "noindex" };
  const searchParams = Promise.resolve(search);
  if (short.item) return itemMetadata({ params: Promise.resolve(short.item), searchParams });
  const metadata = await catalogMetadata({ params: Promise.resolve({ slug: short.slug }), searchParams });
  return { ...metadata, ...(metadata.openGraph ? { openGraph: { ...metadata.openGraph, url: path } } : {}) };
}

export async function ShortLanding({ slug, search }: Omit<Props, "path">) {
  const short = await shortPage(slug);
  if (!short) notFound();
  return short.item
    // Si alguien más comparte la propiedad con su clave, le escriben a esa persona.
    ? <InventoryItemPage params={Promise.resolve(short.item)} searchParams={Promise.resolve({ ...search, a: search.a ?? short.code ?? undefined })} />
    : <InventoryLandingPage params={Promise.resolve({ slug: short.slug })} searchParams={Promise.resolve({ ...search, a: short.code ?? search.a })} />;
}
