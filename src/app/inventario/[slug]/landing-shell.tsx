import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { resolveAccentSet } from "@/lib/branding";
import { withAdvisor } from "@/lib/landing-metrics";
import type { LandingBusiness } from "@/server/catalog/inventory-landing";
import { LandingAnalytics } from "./landing-analytics";
import styles from "./inventory.module.css";

/** Marco de la landing: el logo del negocio y nada más. */
export function LandingShell({ business, children, publishing = false, code = null, product }: { business: LandingBusiness; children: ReactNode; /** Ya está en el formulario para mandar una propiedad. */ publishing?: boolean; /** Enlace de un asesor: se conserva al navegar. */ code?: string | null; /** Propiedad que se está viendo. */ product?: string }) {
  const accent = resolveAccentSet(business.branding.accent, "light");
  return (
    <div className={styles.page} style={{ "--landing-accent": accent.accent, "--landing-on-accent": accent.fg } as CSSProperties}>
      <header className={styles.header}>
        <Link href={withAdvisor(business.path, code)} className={styles.brand} aria-label={`${business.name}: ver todo el inventario`}>
          {business.logoUrl
            // eslint-disable-next-line @next/next/no-img-element -- logo subido por el negocio, con medidas arbitrarias
            ? <img src={`/api/public${business.path}/logo?v=${encodeURIComponent(business.logoUrl.split("/").pop() ?? "")}`} alt={business.name} className={styles.logo} />
            : <span>{business.name}</span>}
        </Link>
        {business.submissions && !publishing && <Link href={withAdvisor(`${business.path}/publicar`, code)} className={styles.publish}>Publicar mi propiedad</Link>}
      </header>
      <main className={styles.main}>{children}</main>
      {business.analyticsId && <LandingAnalytics key={product ?? ""} id={business.analyticsId} slug={business.organizationId} product={product} />}
    </div>
  );
}
