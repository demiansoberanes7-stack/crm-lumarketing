import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { lighterImage } from "@/lib/product-images";
import { getEnv } from "@/lib/env";
import { listLandingItems, resolveLandingBusiness } from "@/server/catalog/inventory-landing";
import { inventoryLandingPath, landingWhatsappUrl } from "@/lib/inventory-landing";
import { sharedPath, withAdvisor } from "@/lib/landing-metrics";
import { assignedCodes, resolveLandingAdvisor } from "@/server/catalog/landing-metrics";
import { itemShortPaths } from "@/server/catalog/short-links";
import { hasShortLanding, ShortLanding, shortLandingMetadata } from "./short-landing";
import { LandingTracker } from "./landing-tracker";
import { WhatsappButton } from "./whatsapp-button";
import { LandingShell } from "./landing-shell";
import styles from "./inventory.module.css";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string | string[]; p?: string | string[]; a?: string | string[] }>;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug } = await params;
  const business = await resolveLandingBusiness(slug);
  if (!business && await hasShortLanding(slug)) return shortLandingMetadata({ slug, search: await searchParams, path: inventoryLandingPath(slug) });
  if (!business) return { title: { absolute: "Inventario no disponible" }, robots: "noindex" };
  const title = `${business.name} | Inventario`;
  const description = `Inventario disponible de ${business.name}.`;
  return {
    metadataBase: new URL(getEnv().APP_BASE_URL),
    title: { absolute: title },
    description,
    ...(business.logoUrl ? { icons: { icon: business.logoUrl } } : {}),
    openGraph: { title, description, url: business.path, images: business.logoUrl ? [business.logoUrl] : [] },
  };
}

export default async function InventoryLandingPage({ params, searchParams }: Props) {
  const [{ slug }, search] = await Promise.all([params, searchParams]);
  const business = await resolveLandingBusiness(slug);
  if (!business && await hasShortLanding(slug)) return <ShortLanding slug={slug} search={search} />;
  if (!business) notFound();
  const query = typeof search.q === "string" ? search.q.trim().slice(0, 120) : "";
  const advisor = await resolveLandingAdvisor(business.organizationId, search.a);
  const code = advisor?.code ?? null;
  const home = withAdvisor(business.path, code);
  const { items, total, page, pages } = await listLandingItems(business, query, search.p);
  const pageHref = (target: number) => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (target > 1) params.set("p", String(target));
    if (code) params.set("a", code);
    return params.size ? `${business.path}?${params}` : business.path;
  };

  const itemPath = (id: string) => withAdvisor(`${business.path}/${encodeURIComponent(id)}`, code);
  const origin = getEnv().APP_BASE_URL;
  const [short, assigned] = await Promise.all([
    itemShortPaths(business.organizationId, items),
    assignedCodes(business.organizationId, items.map((item) => item.id)),
  ]);
  const shared = (id: string) => { const path = short.get(id); return path ? sharedPath(path, code, assigned.get(id)) : itemPath(id); };

  return (
    <LandingShell business={business} code={code}>
      <LandingTracker slug={slug} advisor={code} />
      <h1 className={styles.srOnly}>Inventario de {business.name}</h1>
      <form action={business.path} className={styles.search} role="search">
        {code && <input type="hidden" name="a" value={code} />}
        <input type="search" name="q" defaultValue={query} placeholder="Nombre, ciudad o precio" aria-label="Buscar en el inventario" maxLength={120} />
        <button type="submit">Buscar</button>
      </form>
      {(total > 0 || query) && (
        <p className={styles.count} role="status">
          {total === 1 ? "1 resultado" : `${total} resultados`}
          {query && <> · <Link href={home}>Ver todo</Link></>}
        </p>
      )}
      {items.length ? (
        <ul className={styles.grid}>
          {items.map((item) => (
            <li key={item.id} className={styles.card}>
              <Link href={itemPath(item.id)} className={styles.cardLink}>
                <div className={styles.cover}>
                  {item.photo
                    // eslint-disable-next-line @next/next/no-img-element -- la foto ya se sirve en WebP desde MEDIA_DIR
                    ? <img src={lighterImage(item.photo.url, "preview")} alt={item.photo.alt} loading="lazy" />
                    : <span>Sin fotografía</span>}
                  {item.reserved && <b className={styles.badge}>Reservado</b>}
                </div>
                <div className={styles.cardBody}>
                  <strong className={styles.price}>{item.price ?? "Precio a consultar"}</strong>
                  <h2>{item.title}</h2>
                  {item.location && <p>{item.location}</p>}
                  {item.specs.length > 0 && (
                    <p className={styles.cardSpecs}>{item.specs.slice(0, 4).map((spec) => `${spec.label}: ${spec.value}`).join(" · ")}</p>
                  )}
                  <p className={styles.meta}>{[item.kind, item.code].filter(Boolean).join(" · ")}</p>
                </div>
              </Link>
              <WhatsappButton url={landingWhatsappUrl(advisor?.whatsapp || business.whatsapp, item, new URL(shared(item.id), origin).href)} about={item.title} product={item.id} inCard />
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>
          {query ? `No hay resultados para «${query}».` : "Por ahora no hay inventario disponible."}
        </p>
      )}
      {pages > 1 && (
        <nav className={styles.pager} aria-label="Páginas del inventario">
          {page > 1 ? <Link href={pageHref(page - 1)}>Anterior</Link> : <span />}
          <span>Página {page} de {pages}</span>
          {page < pages ? <Link href={pageHref(page + 1)}>Siguiente</Link> : <span />}
        </nav>
      )}
    </LandingShell>
  );
}
