import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { AdvisorLandingFrame } from "@/components/advisor-landing-frame";
import { advisorCatalogPublicOrigin, advisorLandingPath } from "@/lib/advisor-portal";
import { getEnv } from "@/lib/env";
import { resolveAdvisorLandingByPublishedSlug } from "@/server/advisor-catalog/landing";
import { hasShortLanding, ShortLanding, shortLandingMetadata } from "../inventario/[slug]/short-landing";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ advisorSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const resolveLanding = cache((advisorSlug: string) => resolveAdvisorLandingByPublishedSlug(advisorSlug));

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { advisorSlug } = await params;
  const data = await resolveLanding(advisorSlug);
  if (!data && await hasShortLanding(advisorSlug)) return shortLandingMetadata({ slug: advisorSlug, search: await searchParams, path: `/${advisorSlug}` });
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
  if (!data && await hasShortLanding(advisorSlug)) return <ShortLanding slug={advisorSlug} search={await searchParams} />;
  if (!data) notFound();
  return <AdvisorLandingFrame snapshot={data.snapshot} organizationId={data.organizationId} advisorSlug={data.advisorSlug} />;
}
