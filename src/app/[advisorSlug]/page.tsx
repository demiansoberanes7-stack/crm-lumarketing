import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { AdvisorLandingFrame } from "@/components/advisor-landing-frame";
import { advisorCatalogPublicOrigin, advisorLandingPath } from "@/lib/advisor-portal";
import { getEnv } from "@/lib/env";
import { resolveAdvisorLandingByPublishedSlug } from "@/server/advisor-catalog/landing";

export const dynamic = "force-dynamic";

const resolveLanding = cache((advisorSlug: string) => resolveAdvisorLandingByPublishedSlug(advisorSlug));

export async function generateMetadata({ params }: { params: Promise<{ advisorSlug: string }> }): Promise<Metadata> {
  const { advisorSlug } = await params;
  const data = await resolveLanding(advisorSlug);
  if (!data) return { title: "Web del asesor no disponible" };
  const siteOrigin = advisorCatalogPublicOrigin(getEnv().APP_BASE_URL);
  const title = `${data.snapshot.advisor.displayName} · ${data.snapshot.branding.headline}`;
  const description = data.snapshot.advisor.bio || data.snapshot.branding.description || data.snapshot.branding.subtitle;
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

export default async function AdvisorLandingByShortSlugPage({ params }: { params: Promise<{ advisorSlug: string }> }) {
  const { advisorSlug } = await params;
  const data = await resolveLanding(advisorSlug);
  if (!data) notFound();
  return <AdvisorLandingFrame snapshot={data.snapshot} organizationId={data.organizationId} advisorSlug={data.advisorSlug} />;
}
