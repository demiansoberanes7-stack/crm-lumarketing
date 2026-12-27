import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { resolveLandingBusiness } from "@/server/catalog/inventory-landing";
import { LandingShell } from "../landing-shell";
import styles from "../inventory.module.css";
import { PublishForm } from "./publish-form";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const business = await resolveLandingBusiness((await params).slug);
  return { title: { absolute: business?.submissions ? `Publica tu propiedad | ${business.name}` : "Página no disponible" }, robots: "noindex" };
}

export default async function PublishPropertyPage({ params }: Props) {
  const { slug } = await params;
  const business = await resolveLandingBusiness(slug);
  if (!business?.submissions) notFound();
  return (
    <LandingShell business={business} publishing>
      <div className={styles.form}>
        <Link href={business.path} className={styles.back}>Volver a las propiedades</Link>
        <PublishForm slug={slug} businessName={business.name} homePath={business.path} />
      </div>
    </LandingShell>
  );
}
