import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { resolveAccentSet } from "@/lib/branding";
import type { LandingBusiness } from "@/server/catalog/inventory-landing";
import styles from "./inventory.module.css";

/** Marco de la landing: el logo del negocio y nada más. */
export function LandingShell({ business, children }: { business: LandingBusiness; children: ReactNode }) {
  const accent = resolveAccentSet(business.branding.accent, "light");
  return (
    <div className={styles.page} style={{ "--landing-accent": accent.accent, "--landing-on-accent": accent.fg } as CSSProperties}>
      <header className={styles.header}>
        <Link href={business.path} className={styles.brand} aria-label={`${business.name}: ver todo el inventario`}>
          {business.logoUrl
            // eslint-disable-next-line @next/next/no-img-element -- logo subido por el negocio, con medidas arbitrarias
            ? <img src={business.logoUrl} alt={business.name} className={styles.logo} />
            : <span>{business.name}</span>}
        </Link>
      </header>
      <main className={styles.main}>{children}</main>
    </div>
  );
}
