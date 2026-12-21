import type { Metadata } from "next";
import Image from "next/image";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { formatMoneyCents } from "@/lib/money";
import { advisorPortalPath, advisorWhatsappUrl, parseAdvisorPortalPath } from "@/lib/advisor-portal";
import { catalogImageUrl } from "@/lib/product-images";
import { ensureAdvisorCatalogSchema } from "@/server/advisor-catalog/schema";
import { resolveAdvisorCatalog } from "@/server/advisor-catalog/resolve";
import type { AdvisorCatalogSnapshot } from "@/lib/advisor-catalog";
import styles from "./catalog.module.css";

export const dynamic = "force-dynamic";

async function loadCatalog(pathSlug: string, embedCode?: string, referer?: string | null) {
  const parsed = parseAdvisorPortalPath(pathSlug);
  if (!parsed) return null;
  await ensureAdvisorCatalogSchema();
  const result = await resolveAdvisorCatalog({
    organizationId: parsed.organizationId,
    slug: parsed.slug,
    mode: embedCode ? "embed" : "public",
    embedToken: embedCode,
    referer,
  });
  return result.ok ? { parsed, snapshot: result.snapshot } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadCatalog(slug);
  if (!data) return { title: "Catálogo no disponible" };
  const { snapshot } = data;
  return {
    title: `${snapshot.advisor.displayName} | Catálogo digital`,
    description: snapshot.branding.subtitle,
    robots: snapshot.visibility === "unlisted" ? "noindex, nofollow" : undefined,
    openGraph: {
      title: snapshot.branding.headline,
      description: snapshot.branding.subtitle,
      images: snapshot.advisor.photoUrl ? [catalogImageUrl(data.parsed.organizationId, snapshot.advisor.photoUrl)] : [],
    },
  };
}

function whatsappLink(snapshot: AdvisorCatalogSnapshot, productName = "", code = "") {
  return advisorWhatsappUrl(snapshot.whatsapp.number, snapshot.whatsapp.messageTemplate, productName, code);
}

export default async function AdvisorCatalogPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ embed?: string | string[] }>;
}) {
  const [{ slug }, query, requestHeaders] = await Promise.all([params, searchParams, headers()]);
  const embedCode = typeof query.embed === "string" ? query.embed : undefined;
  const data = await loadCatalog(slug, embedCode, requestHeaders.get("referer"));
  if (!data) notFound();
  const { parsed, snapshot } = data;
  const photoUrl = snapshot.advisor.photoUrl ? catalogImageUrl(parsed.organizationId, snapshot.advisor.photoUrl) : null;
  const logoUrl = snapshot.branding.logoUrl ? catalogImageUrl(parsed.organizationId, snapshot.branding.logoUrl) : null;
  const genericLink = whatsappLink(snapshot);

  return <main className={styles.page}>
    <header className={styles.header}>
      <a href="#inicio" className={styles.brand} aria-label="Ir al inicio">{logoUrl ? <Image src={logoUrl} alt="Logotipo" width={150} height={44} unoptimized /> : <span>{snapshot.advisor.name}</span>}</a>
      <nav aria-label="Navegación"><a href="#asesor">Asesor</a><a href="#inventario">Inventario</a>{genericLink && <a className={styles.navCta} href={genericLink} target="_blank" rel="noreferrer">Contactar</a>}</nav>
    </header>
    <section id="inicio" className={styles.hero}>
      <div className={styles.heroCopy}>
        <p className={styles.eyebrow}>CATÁLOGO PERSONAL</p>
        <h1>{snapshot.branding.headline}</h1>
        <p className={styles.subtitle}>{snapshot.branding.subtitle}</p>
        <p className={styles.description}>{snapshot.branding.description}</p>
        <a className={styles.primaryCta} href="#inventario">Explorar inventario <span aria-hidden>↗</span></a>
      </div>
      <div className={styles.heroVisual}>
        <div className={styles.sun} />
        {photoUrl ? <Image src={photoUrl} alt={snapshot.advisor.name} width={290} height={290} unoptimized /> : <div className={styles.avatar}>{snapshot.advisor.name.slice(0, 1).toUpperCase()}</div>}
        <p>{snapshot.advisor.displayName}</p>
        {snapshot.advisor.roleTitle && <p className={styles.subtitle}>{snapshot.advisor.roleTitle}</p>}
      </div>
      <div className={styles.heroFooter}><span>Asesoría personalizada</span><span>{snapshot.properties.length} opciones disponibles</span><span>Contacto directo</span></div>
    </section>
    <section id="asesor" className={styles.intro}><p className={styles.eyebrow}>TU ASESOR</p><h2>{snapshot.advisor.displayName}</h2>{snapshot.advisor.roleTitle && <p>{snapshot.advisor.roleTitle}</p>}<p>{snapshot.advisor.bio || snapshot.branding.description || "Estoy aquí para ayudarte a encontrar la propiedad adecuada."}</p>{snapshot.advisor.email && <p><a href={`mailto:${snapshot.advisor.email}`}>{snapshot.advisor.email}</a></p>}{snapshot.advisor.phone && <p><a href={`tel:${snapshot.advisor.phone.replace(/[^\d+]/g, "")}`}>{snapshot.advisor.phone}</a></p>}</section>
    <section id="inventario" className={styles.inventory}>
      <div className={styles.sectionHead}><div><p className={styles.eyebrow}>SELECCIÓN DISPONIBLE</p><h2>Explora el inventario</h2></div><span>{snapshot.properties.length} resultados</span></div>
      {snapshot.properties.length ? <div className={styles.grid}>{snapshot.properties.map((product) => {
        const link = whatsappLink(snapshot, product.name, product.code);
        return <article className={styles.card} key={product.id}>
          {product.imageUrl ? <Image className={styles.productImage} src={product.imageUrl} alt={product.name} width={960} height={640} unoptimized /> : <div className={styles.imagePlaceholder}>Propiedad</div>}
          <div className={styles.cardBody}><p className={styles.cardType}>{[product.propertyType || (product.type === "inmueble" ? "PROPIEDAD" : "PRODUCTO"), product.operation, product.code].filter(Boolean).join(" · ")}</p><h3>{product.name}</h3>{product.owner && <p className={styles.cardDescription}>Propiedad de {product.owner}</p>}{product.shortDescription && <p className={styles.cardDescription}>{product.shortDescription}</p>}<div className={styles.cardFooter}><strong>{formatMoneyCents(product.priceCents, product.currency) ?? "Consultar"}</strong>{link && <a href={link} target="_blank" rel="noreferrer">Consultar ↗</a>}</div></div>
        </article>;
      })}</div> : <p className={styles.empty}>Aún no hay publicaciones disponibles en este catálogo.</p>}
    </section>
    <footer className={styles.footer}><span>{snapshot.advisor.displayName} · Catálogo digital</span>{logoUrl && <Image src={logoUrl} alt="Logotipo" width={130} height={40} unoptimized />}</footer>
    {genericLink && <a className={styles.whatsapp} href={genericLink} target="_blank" rel="noreferrer" aria-label="Contactar por WhatsApp">WhatsApp</a>}
    <span className={styles.canonical} aria-hidden>{advisorPortalPath(parsed.organizationId, parsed.slug)}</span>
  </main>;
}
