import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { advisorWhatsappUrl, parseAdvisorPortalPath } from "@/lib/advisor-portal";
import { formatMoneyCents } from "@/lib/money";
import { ensureAdvisorCatalogSchema } from "@/server/advisor-catalog/schema";
import { resolveAdvisorCatalog } from "@/server/advisor-catalog/resolve";
import { renderThemeHtml } from "@/server/advisor-catalog/theme";
import { getAssignmentBySlug, getCatalogConfigById, getTheme } from "@/server/advisor-catalog/service";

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
  const theme = await getTheme(parsed.organizationId, assignment.themeId);
  return { snapshot: result.snapshot, theme, assignment };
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
  const { snapshot, theme } = data;
  const manifest = theme?.manifest as { css?: string; template?: string } | undefined;

  if (theme && theme.status === "published" && theme.version === data.assignment.themeVersion) {
    const html = renderThemeHtml(snapshot, { css: manifest?.css ?? "", template: manifest?.template ?? null });
    return <div dangerouslySetInnerHTML={{ __html: html }} />;
  }

  const digits = snapshot.whatsapp.number.replace(/\D/g, "");
  const whatsapp = digits.length >= 10
    ? advisorWhatsappUrl(digits, snapshot.whatsapp.messageTemplate, "", "")
    : null;
  return <main style={{ maxWidth: 960, margin: "0 auto", padding: "clamp(24px,5vw,72px) 20px", fontFamily: "system-ui, sans-serif" }}>
    <p style={{ letterSpacing: ".14em", fontSize: 12 }}>CATÁLOGO PERSONAL</p>
    <h1>{snapshot.branding.headline}</h1>
    <p>{snapshot.branding.subtitle}</p>
    <p>{snapshot.branding.description}</p>
    <p><strong>{snapshot.advisor.name}</strong></p>
    {whatsapp && <a href={whatsapp} target="_blank" rel="noreferrer">Contactar por WhatsApp</a>}
    <section style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", marginTop: 32 }}>
      {snapshot.properties.map((property) => <article key={property.id}>
        <h2>{property.name}</h2>
        <p>{[property.zone, property.operation, property.code].filter(Boolean).join(" · ")}</p>
        <strong>{formatMoneyCents(property.priceCents, property.currency) ?? "Consultar"}</strong>
      </article>)}
    </section>
  </main>;
}
