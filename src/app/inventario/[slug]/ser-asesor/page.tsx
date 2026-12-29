import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { withAdvisor } from "@/lib/landing-metrics";
import { resolveLandingBusiness } from "@/server/catalog/inventory-landing";
import { resolveLandingAdvisor } from "@/server/catalog/landing-metrics";
import { LandingShell } from "../landing-shell";
import styles from "../inventory.module.css";
import { ApplyForm } from "./apply-form";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ a?: string | string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const business = await resolveLandingBusiness((await params).slug);
  return { title: { absolute: business?.recruits ? `Quiero ser asesor | ${business.name}` : "Página no disponible" }, robots: "noindex" };
}

export default async function ApplyAsAdvisorPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const business = await resolveLandingBusiness(slug);
  if (!business?.recruits) notFound();
  const code = (await resolveLandingAdvisor(business.organizationId, (await searchParams).a))?.code ?? null;
  const home = withAdvisor(business.path, code);
  return (
    <LandingShell business={business} code={code} applying>
      <div className={styles.form}>
        <Link href={home} className={styles.back}>Volver a las propiedades</Link>
        <ApplyForm slug={slug} businessName={business.name} homePath={home} />
      </div>
    </LandingShell>
  );
}
