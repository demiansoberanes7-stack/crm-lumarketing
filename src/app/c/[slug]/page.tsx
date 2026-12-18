import type { Metadata } from "next";
import Image from "next/image";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { formatMoneyCents } from "@/lib/money";
import { advisorPortalPath, advisorWhatsappUrl, parseAdvisorPortalPath } from "@/lib/advisor-portal";
import { inventoryCodeFromId } from "@/lib/catalog/code";
import { catalogImageUrl } from "@/lib/product-images";
import { primaryImagesByProducts } from "@/server/catalog/images";
import { listCatalogProducts } from "@/server/catalog/service";
import { listProjectMembers } from "@/server/projects/members";
import { getBusinessSettings } from "@/server/business-settings";
import { ensureAdvisorPortalSchema } from "@/server/advisor-portal/schema";
import { getAdvisorPortalBySlug } from "@/server/advisor-portal/service";
import { originFromReferer, verifyWebLinkCode } from "@/server/advisor-portal/web-link";
import styles from "./catalog.module.css";

export const dynamic = "force-dynamic";

async function loadPortal(pathSlug: string, embedCode?: string, referer?: string | null) {
  const parsed = parseAdvisorPortalPath(pathSlug);
  if (!parsed) return null;
  await ensureAdvisorPortalSchema();
  const portal = await getAdvisorPortalBySlug(parsed.organizationId, parsed.slug);
  if (!portal) return null;
  if (embedCode && (
    !verifyWebLinkCode(embedCode, portal.webLinkTokenHash)
    || !portal.websiteOrigin
    || originFromReferer(referer ?? null) !== portal.websiteOrigin
  )) return null;
  const [members, rows, business] = await Promise.all([
    listProjectMembers(parsed.organizationId),
    listCatalogProducts(parsed.organizationId, { assignedUserId: portal.userId, limit: 500 }),
    getBusinessSettings(parsed.organizationId),
  ]);
  const member = members.find((item) => item.userId === portal.userId);
  if (!member) return null;
  const products = rows.filter((product) => product.available && ((product.tipo === "inmueble" && portal.showProperties) || (product.tipo === "producto" && portal.showProducts)));
  const images = await primaryImagesByProducts(parsed.organizationId, products.map((product) => product.id));
  return { parsed, portal, member, products, images, business };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadPortal(slug);
  if (!data) return { title: "Catálogo no disponible" };
  return {
    title: `${data.member.name || data.member.email} | Catálogo digital`,
    description: data.portal.subtitle,
    openGraph: { title: data.portal.headline, description: data.portal.subtitle, images: data.portal.photoPath ? [catalogImageUrl(data.parsed.organizationId, data.portal.photoPath)] : [] },
  };
}

export default async function AdvisorCatalogPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ embed?: string | string[] }>;
}) {
  const [{ slug }, query, requestHeaders] = await Promise.all([params, searchParams, headers()]);
  const embedCode = typeof query.embed === "string" ? query.embed : undefined;
  const data = await loadPortal(slug, embedCode, requestHeaders.get("referer"));
  if (!data) notFound();
  const { parsed, portal, member, products, images, business } = data;
  const photoUrl = portal.photoPath ? catalogImageUrl(parsed.organizationId, portal.photoPath) : null;
  const logoUrl = portal.logoPath ? catalogImageUrl(parsed.organizationId, portal.logoPath) : business.logoUrl || null;

  return <main className={styles.page}>
    <header className={styles.header}>
      <a href="#inicio" className={styles.brand} aria-label="Ir al inicio">{logoUrl ? <Image src={logoUrl} alt="Logotipo" width={150} height={44} unoptimized /> : <span>{member.name || "Asesor inmobiliario"}</span>}</a>
      <nav aria-label="Navegación"><a href="#asesor">Asesor</a><a href="#inventario">Inventario</a>{portal.whatsappNumber && <a className={styles.navCta} href={advisorWhatsappUrl(portal.whatsappNumber, "Hola, quiero conocer tu catálogo.", "", "") ?? undefined} target="_blank" rel="noreferrer">Contactar</a>}</nav>
    </header>
    <section id="inicio" className={styles.hero}>
      <div className={styles.heroCopy}>
        <p className={styles.eyebrow}>CATÁLOGO PERSONAL</p>
        <h1>{portal.headline}</h1>
        <p className={styles.subtitle}>{portal.subtitle}</p>
        <p className={styles.description}>{portal.description}</p>
        <a className={styles.primaryCta} href="#inventario">Explorar inventario <span aria-hidden>↗</span></a>
      </div>
      <div className={styles.heroVisual}>
        <div className={styles.sun} />
        {photoUrl ? <Image src={photoUrl} alt={member.name || "Asesor"} width={290} height={290} unoptimized /> : <div className={styles.avatar}>{(member.name || member.email).slice(0, 1).toUpperCase()}</div>}
        <p>{member.name || member.email}</p>
      </div>
      <div className={styles.heroFooter}><span>Asesoría personalizada</span><span>{products.length} opciones disponibles</span><span>Contacto directo</span></div>
    </section>
    <section id="asesor" className={styles.intro}><p className={styles.eyebrow}>TU ASESOR</p><h2>{member.name || member.email}</h2><p>{portal.description || "Estoy aquí para ayudarte a encontrar la propiedad adecuada."}</p></section>
    <section id="inventario" className={styles.inventory}>
      <div className={styles.sectionHead}><div><p className={styles.eyebrow}>SELECCIÓN DISPONIBLE</p><h2>Explora el inventario</h2></div><span>{products.length} resultados</span></div>
      {products.length ? <div className={styles.grid}>{products.map((product) => {
        const image = images[product.id];
        const characteristics = product.caracteristicas ?? {};
        const code = Object.entries(characteristics).find(([key]) => ["codigo", "código", "code"].includes(key.trim().toLocaleLowerCase("es-MX")))?.[1] ?? inventoryCodeFromId(product.id);
        const message = advisorWhatsappUrl(portal.whatsappNumber, portal.whatsappMessage, product.name, code);
        return <article className={styles.card} key={product.id}>
          {image ? <Image className={styles.productImage} src={image.fichaUrl ?? image.url} alt={image.altText ?? product.name} width={960} height={640} unoptimized /> : <div className={styles.imagePlaceholder}>Propiedad</div>}
          <div className={styles.cardBody}><p className={styles.cardType}>{product.tipo === "inmueble" ? "PROPIEDAD" : "PRODUCTO"} · {code}</p><h3>{product.name}</h3>{product.shortDescription && <p className={styles.cardDescription}>{product.shortDescription}</p>}<div className={styles.cardFooter}><strong>{formatMoneyCents(product.price, product.currency ?? "MXN") ?? "Consultar"}</strong>{message && <a href={message} target="_blank" rel="noreferrer">Consultar ↗</a>}</div></div>
        </article>;
      })}</div> : <p className={styles.empty}>Aún no hay publicaciones disponibles en este catálogo.</p>}
    </section>
    <footer className={styles.footer}><span>{member.name || member.email} · Catálogo digital</span>{logoUrl && <Image src={logoUrl} alt="Logotipo" width={130} height={40} unoptimized />}</footer>
    {portal.whatsappNumber && <a className={styles.whatsapp} href={advisorWhatsappUrl(portal.whatsappNumber, "Hola, quiero conocer tu catálogo.", "", "") ?? undefined} target="_blank" rel="noreferrer" aria-label="Contactar por WhatsApp">WhatsApp</a>}
    <span className={styles.canonical} aria-hidden>{advisorPortalPath(parsed.organizationId, portal.slug)}</span>
  </main>;
}
