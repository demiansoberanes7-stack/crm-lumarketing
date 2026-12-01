import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import { isZorroTechName } from "@/lib/brand";
import { DEFAULT_BRANDING, resolveAccentSet } from "@/lib/branding";
import { getBrandingContextForRequest } from "@/server/branding";
import "./zorro-auth.css";

/**
 * Pantalla de acceso de la instancia.
 *
 * Dos paneles: marca a la izquierda, formulario a la derecha, con el sello de la
 * instancia apoyado sobre el borde superior de la tarjeta. La autenticación real
 * vive en cada página (login/register) y NO cambia aquí: este layout solo aporta
 * la escenografía y el contorno responsivo.
 *
 * La escenografía es white-label: el nombre, la inicial del sello y el acento
 * salen de la marca de la petición. Sin sesión (aquí es donde se está) manda la
 * regla pública —una sola organización en la instancia, marca neutra si hay
 * varias—, así que un cliente nunca ve la identidad de otro en la puerta. El
 * color se calcula para fondo CLARO aunque el usuario traiga el tema oscuro: esta
 * pantalla siempre es clara y el acento de tema oscuro está aclarado a propósito
 * para verse sobre negro.
 */
export default async function AuthLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  const ctx = await getBrandingContextForRequest().catch(() => null);
  const branding = ctx?.branding ?? DEFAULT_BRANDING;
  const marcaMadre = isZorroTechName(branding.name);
  // La puerta de Zorro Tech es naranja; un negocio white-label conserva su
  // propio acento para no romper su identidad.
  const acento = resolveAccentSet(marcaMadre ? "#f56600" : branding.accent, "light");

  const estilo = {
    "--zx-accent": acento.accent,
    "--zx-hover": acento.hover,
    "--zx-soft": acento.soft,
    "--zx-text": acento.text,
    "--zx-fg": acento.fg,
  } as CSSProperties;

  return (
    <main className="zx-page" style={estilo}>
      <section className="zx-form-panel" aria-label="Acceso a tu cuenta">
        <span className="zx-mark" aria-hidden="true">
          <Image
            src="/brand/zorro-tech.png"
            alt=""
            fill
            sizes="136px"
            priority
            className="zx-fox"
          />
        </span>
        {children}
      </section>
    </main>
  );
}
