import { ensureAdvisorCatalogSchema } from "@/server/advisor-catalog/schema";
import { resolveAdvisorCatalog } from "@/server/advisor-catalog/resolve";
import {
  getAssignmentBySlug,
  getCatalogConfigById,
  getOrganizationBySlug,
  getOrganizationPublicSlug,
} from "@/server/advisor-catalog/service";

async function resolvePublishedLanding(organizationId: string, publishedSlug: string, organizationSlug: string | null) {
  if (!organizationSlug) return null;
  const assignment = await getAssignmentBySlug(organizationId, publishedSlug);
  if (!assignment?.isActive) return null;
  const config = await getCatalogConfigById(organizationId, assignment.configId);
  if (!config) return null;
  const result = await resolveAdvisorCatalog({
    organizationId,
    slug: config.advisorSlug,
    mode: "landing",
    landingSlug: publishedSlug,
  });
  if (!result.ok) return null;
  return {
    snapshot: result.snapshot,
    assignment,
    organizationId,
    organizationSlug,
    publishedSlug,
    advisorSlug: config.advisorSlug,
  };
}

export async function resolveAdvisorLandingByOrganizationSlug(organizationSlug: string, publishedSlug: string) {
  await ensureAdvisorCatalogSchema();
  if (!/^[a-z0-9][a-z0-9-]{0,254}$/i.test(organizationSlug) || !/^[a-z0-9][a-z0-9-]{0,79}$/i.test(publishedSlug)) return null;
  const organization = await getOrganizationBySlug(organizationSlug.toLowerCase());
  if (!organization?.slug) return null;
  return resolvePublishedLanding(organization.id, publishedSlug.toLowerCase(), organization.slug);
}

export async function resolveAdvisorLandingByOrganizationId(organizationId: string, publishedSlug: string) {
  await ensureAdvisorCatalogSchema();
  const organizationSlug = await getOrganizationPublicSlug(organizationId);
  return resolvePublishedLanding(organizationId, publishedSlug, organizationSlug);
}
