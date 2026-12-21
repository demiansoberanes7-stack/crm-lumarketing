import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { parseAdvisorPortalPath } from "@/lib/advisor-portal";
import { ensureAdvisorCatalogSchema } from "@/server/advisor-catalog/schema";
import { resolveAdvisorCatalog } from "@/server/advisor-catalog/resolve";
import { getAssignmentBySlug, getCatalogConfigById } from "@/server/advisor-catalog/service";

export const dynamic = "force-dynamic";

async function resolveLanding(pathSlug: string) {
  const parsed = parseAdvisorPortalPath(pathSlug);
  if (!parsed) return null;
  await ensureAdvisorCatalogSchema();
  const assignment = await getAssignmentBySlug(parsed.organizationId, parsed.slug);
  if (!assignment?.isActive) return null;
  const config = await getCatalogConfigById(parsed.organizationId, assignment.configId);
  if (!config) return null;
  const result = await resolveAdvisorCatalog({
    organizationId: parsed.organizationId,
    slug: config.advisorSlug,
    mode: "landing",
    landingSlug: parsed.slug,
  });
  if (!result.ok) return null;
  return { snapshot: result.snapshot, assignment, organizationId: parsed.organizationId, advisorSlug: config.advisorSlug };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await resolveLanding(slug);
  if (!data) return { title: "Catálogo no disponible" };
  return {
    title: data.snapshot.branding.headline,
    description: data.snapshot.branding.subtitle,
    robots: data.snapshot.visibility === "unlisted" ? "noindex, nofollow" : undefined,
  };
}

export default async function AdvisorLandingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await resolveLanding(slug);
  if (!data) notFound();
  const { snapshot, organizationId, advisorSlug } = data;
  const catalogUrl = `/api/catalog/public/${encodeURIComponent(organizationId)}/${encodeURIComponent(advisorSlug)}`;
  const templateUrl = `/advisor-web-template/index.html?catalog=${encodeURIComponent(catalogUrl)}`;
  return <main className="fixed inset-0 bg-white">
    <iframe
      src={templateUrl}
      title={`Web inmobiliaria de ${snapshot.advisor.displayName}`}
      className="block h-full w-full border-0"
    />
  </main>;
}
