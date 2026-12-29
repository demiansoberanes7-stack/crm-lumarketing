import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getEnv } from "@/lib/env";
import { findLandingItem, resolveLandingBusiness } from "@/server/catalog/inventory-landing";
import { landingWhatsappUrl } from "@/lib/inventory-landing";
import { sharedPath, withAdvisor } from "@/lib/landing-metrics";
import { assignedCodes, resolveLandingAdvisor } from "@/server/catalog/landing-metrics";
import { getDistribution } from "@/server/distribution/settings";
import { itemShortPaths } from "@/server/catalog/short-links";
import { LandingTracker } from "../landing-tracker";
import { WhatsappButton } from "../whatsapp-button";
import { LandingShell } from "../landing-shell";
import styles from "../inventory.module.css";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ a?: string | string[]; utm_campaign?: string | string[]; utm_source?: string | string[] }> };

async function load({ params }: Props) {
  const { slug, id } = await params;
  const business = await resolveLandingBusiness(slug);
  const item = business ? await findLandingItem(business, id) : null;
  return business && item ? { business, item } : null;
}

/** La dirección corta que se comparte: lleva a quien la abrió con el mismo asesor. */
const shortPath = cache(async (organizationId: string, item: { id: string; title: string }, code: string | null) => {
  const [paths, assigned] = await Promise.all([itemShortPaths(organizationId, [item]), assignedCodes(organizationId, [item.id])]);
  return sharedPath(paths.get(item.id)!, code, assigned.get(item.id));
});

/** Lleva la propiedad, el asesor del enlace y la campaña de donde vino. */
async function attentionPath(props: Props, path: string, id: string, code: string | null): Promise<string> {
  const search = await props.searchParams;
  const query = new URLSearchParams({ propiedad: id });
  if (code) query.set("a", code);
  for (const key of ["utm_campaign", "utm_source"] as const) if (typeof search[key] === "string") query.set(key, search[key].slice(0, 120));
  return `${path}/asesor?${query}`;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const data = await load(props);
  if (!data) return { title: { absolute: "Inventario no disponible" }, robots: "noindex" };
  const { business, item } = data;
  const code = (await resolveLandingAdvisor(business.organizationId, (await props.searchParams).a))?.code ?? null;
  const title = `${item.title} | ${business.name}`;
  const description = [item.price, item.kind, item.location].filter(Boolean).join(" · ");
  const image = item.photos[0] || business.logoUrl ? { url: `/api/public/inventario/${encodeURIComponent((await props.params).slug)}/foto/${encodeURIComponent(item.id)}`, width: 1200, height: 630, type: "image/jpeg", alt: item.title } : null;
  return {
    metadataBase: new URL(getEnv().APP_BASE_URL),
    title: { absolute: title },
    description,
    ...(business.logoUrl ? { icons: { icon: business.logoUrl } } : {}),
    openGraph: { title, description, url: await shortPath(business.organizationId, item, code), images: image ? [image] : [] },
    twitter: { card: "summary_large_image", title, description, images: image ? [image.url] : [] },
  };
}

export default async function InventoryItemPage(props: Props) {
  const data = await load(props);
  if (!data) notFound();
  const { business, item } = data;
  const advisor = await resolveLandingAdvisor(business.organizationId, (await props.searchParams).a);
  const code = advisor?.code ?? null;
  const attention = (await getDistribution(business.organizationId)).page.enabled ? await attentionPath(props, business.path, item.id, code) : null;
  const short = await shortPath(business.organizationId, item, code);
  return (
    <LandingShell business={business} code={code} product={item.id}>
      <LandingTracker slug={(await props.params).slug} advisor={code} product={item.id} />
      <Link href={withAdvisor(business.path, code)} className={styles.back}>← Ver todo el inventario</Link>
      <article className={styles.detail}>
        {item.photos.length > 0 ? (
          <div className={styles.gallery} tabIndex={item.photos.length > 1 ? 0 : undefined} role="group" aria-label={`Fotos (${item.photos.length})`}>
            {item.photos.map((photo, index) => (
              // eslint-disable-next-line @next/next/no-img-element -- la foto ya se sirve en WebP desde MEDIA_DIR
              <img key={photo.url} src={photo.url} alt={photo.alt} loading={index ? "lazy" : "eager"} />
            ))}
          </div>
        ) : <div className={styles.noPhoto}>Sin fotografía</div>}
        <div className={styles.info}>
          <p className={styles.meta}>{[item.kind, item.code].filter(Boolean).join(" · ")}</p>
          <h1>{item.title}</h1>
          {item.location && <p>{item.location}</p>}
          <strong className={styles.detailPrice}>{item.price ?? "Precio a consultar"}</strong>
          {item.reserved && <p><b className={styles.reserved}>Reservado</b></p>}
          <WhatsappButton
            url={landingWhatsappUrl(advisor?.whatsapp || business.whatsapp, item, new URL(short, getEnv().APP_BASE_URL).href)}
            about={item.title}
            product={item.id}
          />
          {attention && <Link href={attention} className={styles.attend}>¿Quieres ser atendido por un asesor?</Link>}
          {item.specs.length > 0 && (
            <dl className={styles.specs}>
              {item.specs.map((spec) => <div key={spec.label}><dt>{spec.label}</dt><dd>{spec.value}</dd></div>)}
            </dl>
          )}
          {item.financing && <section><h2>Formas de pago</h2><p>{item.financing}</p></section>}
          {item.amenities && <section><h2>Amenidades</h2><p>{item.amenities}</p></section>}
          {item.description && <section><h2>Descripción</h2><p className={styles.prose}>{item.description}</p></section>}
        </div>
      </article>
    </LandingShell>
  );
}
