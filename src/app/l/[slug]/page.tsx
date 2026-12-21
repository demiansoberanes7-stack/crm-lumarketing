import type { Metadata } from "next";
import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { advisorCatalogPublicOrigin, advisorLandingPath, parseAdvisorPortalPath } from "@/lib/advisor-portal";
import { getEnv } from "@/lib/env";
import { resolveAdvisorLandingByOrganizationId } from "@/server/advisor-catalog/landing";

export const dynamic = "force-dynamic";

const resolveLanding = cache(async (pathSlug: string) => {
  const parsed = parseAdvisorPortalPath(pathSlug);
  if (!parsed) return null;
  return resolveAdvisorLandingByOrganizationId(parsed.organizationId, parsed.slug);
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await resolveLanding(slug);
  if (!data) return { title: "Catálogo no disponible" };
  const siteOrigin = advisorCatalogPublicOrigin(getEnv().APP_BASE_URL);
  const title = `${data.snapshot.advisor.displayName} · ${data.snapshot.branding.headline}`;
  const description = data.snapshot.advisor.bio || data.snapshot.branding.description || data.snapshot.branding.subtitle;
  const imagePath = data.snapshot.advisor.photoUrl || data.snapshot.branding.logoUrl;
  const imageUrl = imagePath ? new URL(imagePath, siteOrigin).toString() : undefined;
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
      url: new URL(advisorLandingPath(data.organizationSlug, data.publishedSlug), siteOrigin).toString(),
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

export default async function AdvisorLandingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await resolveLanding(slug);
  if (!data) notFound();
  permanentRedirect(advisorLandingPath(data.organizationSlug, data.publishedSlug));
}
