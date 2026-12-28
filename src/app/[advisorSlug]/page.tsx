import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { AdvisorLandingFrame } from "@/components/advisor-landing-frame";
import { advisorCatalogPublicOrigin, advisorLandingPath } from "@/lib/advisor-portal";
import { getEnv } from "@/lib/env";
import { resolveAdvisorLandingByPublishedSlug } from "@/server/advisor-catalog/landing";
import { advisorCodeOf } from "@/server/catalog/landing-metrics";
import { resolveShortLink } from "@/server/catalog/short-links";
import InventoryLandingPage, { generateMetadata as catalogMetadata } from "../inventario/[slug]/page";
import InventoryItemPage, { generateMetadata as itemMetadata } from "../inventario/[slug]/[id]/page";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ advisorSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Dirección corta del catálogo: la misma página pública, sin la dirección larga. */
const shortPage = cache(async (advisorSlug: string) => {
  const link = await resolveShortLink(advisorSlug);
  if (!link) return null;
  const slug = link.organizationId;
  if (link.kind === "ficha") return { kind: link.kind, params: { slug, id: link.targetId }, code: null };
  return { kind: link.kind, params: { slug }, code: link.targetId ? await advisorCodeOf(link.organizationId, link.targetId) : null };
});

const resolveLanding = cache((advisorSlug: string) => resolveAdvisorLandingByPublishedSlug(advisorSlug));

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { advisorSlug } = await params;
  const data = await resolveLanding(advisorSlug);
  const short = data ? null : await shortPage(advisorSlug);
  if (short?.kind === "ficha") return itemMetadata({ params: Promise.resolve(short.params as { slug: string; id: string }), searchParams });
  if (short) {
    const metadata = await catalogMetadata({ params: Promise.resolve(short.params), searchParams });
    return { ...metadata, ...(metadata.openGraph ? { openGraph: { ...metadata.openGraph, url: `/${advisorSlug}` } } : {}) };
  }
  if (!data) return { title: "Web del asesor no disponible" };
  const siteOrigin = advisorCatalogPublicOrigin(getEnv().APP_BASE_URL);
  const title = data.snapshot.branding.headline;
  const description = data.snapshot.branding.description;
  const imagePath = data.snapshot.advisor.photoUrl || data.snapshot.branding.logoUrl;
  const imageUrl = imagePath ? new URL(imagePath, siteOrigin).toString() : undefined;
  const publicUrl = new URL(advisorLandingPath(data.publishedSlug), siteOrigin).toString();

  return {
    metadataBase: new URL(siteOrigin),
    title,
    description,
    openGraph: {
      type: "website",
      locale: "es_MX",
      siteName: data.snapshot.advisor.displayName,
      title,
      description,
      url: publicUrl,
      ...(imageUrl ? { images: [{ url: imageUrl }] } : {}),
    },
    twitter: {
      card: imageUrl ? "summary_large_image" : "summary",
      title,
      description,
      ...(imageUrl ? { images: [imageUrl] } : {}),
    },
    robots: data.snapshot.visibility === "unlisted" ? "noindex, nofollow" : undefined,
  };
}

export default async function AdvisorLandingByShortSlugPage({ params, searchParams }: Props) {
  const { advisorSlug } = await params;
  const data = await resolveLanding(advisorSlug);
  const short = data ? null : await shortPage(advisorSlug);
  if (short) {
    const search = await searchParams;
    const query = Promise.resolve({ ...search, a: short.code ?? search.a });
    return short.kind === "ficha"
      ? <InventoryItemPage params={Promise.resolve(short.params as { slug: string; id: string })} searchParams={query} />
      : <InventoryLandingPage params={Promise.resolve(short.params)} searchParams={query} />;
  }
  if (!data) notFound();
  return <AdvisorLandingFrame snapshot={data.snapshot} organizationId={data.organizationId} advisorSlug={data.advisorSlug} />;
}
