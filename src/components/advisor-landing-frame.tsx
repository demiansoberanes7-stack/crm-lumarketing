import type { AdvisorCatalogSnapshot } from "@/lib/advisor-catalog";

export function AdvisorLandingFrame({ snapshot, organizationId, advisorSlug }: {
  snapshot: AdvisorCatalogSnapshot;
  organizationId: string;
  advisorSlug: string;
}) {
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
