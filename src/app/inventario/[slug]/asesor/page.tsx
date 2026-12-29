import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { withAdvisor } from "@/lib/landing-metrics";
import { publicAdvisors } from "@/server/advisor-portal/profile";
import { findLandingItem, resolveLandingBusiness } from "@/server/catalog/inventory-landing";
import { resolveLandingAdvisor } from "@/server/catalog/landing-metrics";
import { getDistribution } from "@/server/distribution/settings";
import { LandingShell } from "../landing-shell";
import styles from "../inventory.module.css";
import { AttentionForm } from "./attention-form";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (value: string | string[] | undefined, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

async function load(slug: string) {
  const business = await resolveLandingBusiness(slug);
  const config = business ? await getDistribution(business.organizationId) : null;
  return business && config?.page.enabled ? { business, config } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load((await params).slug);
  return { title: { absolute: data ? `Te atiende un asesor | ${data.business.name}` : "Página no disponible" }, robots: "noindex" };
}

export default async function AttentionPage({ params, searchParams }: Props) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const data = await load(slug);
  if (!data) notFound();
  const { business, config } = data;
  const [advisor, item, people] = await Promise.all([
    resolveLandingAdvisor(business.organizationId, query.a),
    query.propiedad ? findLandingItem(business, one(query.propiedad, 255)) : null,
    publicAdvisors(business.organizationId, config),
  ]);
  const code = advisor?.code ?? null;
  const back = withAdvisor(item ? `${business.path}/${encodeURIComponent(item.id)}` : business.path, code);
  return (
    <LandingShell business={business} code={code}>
      <div className={styles.form}>
        <Link href={back} className={styles.back}>{item ? "Volver a la propiedad" : "Volver a las propiedades"}</Link>
        <AttentionForm
          slug={slug} businessName={business.name} backPath={back} askAds={config.page.adsConsent} questions={config.page.questions}
          property={item ? { id: item.id, title: item.title } : null}
          // La clave interna de cada persona no sale del servidor.
          advisors={people.map(({ userId: _hidden, ...person }) => person)}
          code={code ?? ""} campaign={one(query.utm_campaign, 120)} origin={one(query.utm_source, 80)}
        />
      </div>
    </LandingShell>
  );
}
