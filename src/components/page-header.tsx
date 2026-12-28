import { isValidElement, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { PhoneOptions } from "@/components/phone-options";
import { cn } from "@/lib/utils";

/**
 * Cabecera común de módulo.
 *
 * Antes cada pantalla repetía su propio `<header>` con el título de 17 px en
 * negrita: mismo contenido, cinco paddings distintos. Aquí el contexto del
 * módulo (`kicker`), el título, una línea de descripción y las acciones viven
 * en un solo sitio. `children` recibe la fila extra que algunas pantallas
 * necesitan (pestañas, filtros), para no volver a duplicar el borde.
 *
 * En el teléfono el botón de agregar queda junto al título y las demás acciones
 * se guardan detrás de «Opciones» (`PhoneOptions`). Si la pantalla solo tiene un
 * botón, ese botón ocupa su lugar.
 */
export function PageHeader({
  module,
  title,
  description,
  back,
  actions,
  children,
  className,
  phoneExtras,
  phoneActive,
  phoneRow = false,
}: {
  /** Ruta de contexto, p. ej. «Comercial · Cotizador». */
  module?: string;
  title: ReactNode;
  description?: ReactNode;
  /** Pantalla de la que se viene, cuando esta no está en el menú. */
  back?: { href: string; label: string };
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** Con `true`, la pantalla marca más cosas con `data-phone-extra`; con `false`, nada se guarda. */
  phoneExtras?: boolean;
  /** Hay un filtro puesto que en el teléfono no se ve. */
  phoneActive?: boolean;
  /** En el teléfono todos los botones van junto al título, sin «Opciones». */
  phoneRow?: boolean;
}) {
  const lone = phoneRow || !phoneExtras && isValidElement(actions) && (actions.type === AddButton || actions.type === Button);
  const stowed = phoneExtras ?? Boolean(actions);
  return (
    <header
      className={cn(
        "shrink-0 border-b bg-background px-4 py-3 sm:px-6 sm:py-3.5",
        className
      )}
    >
      <div data-header-row className={cn("flex flex-wrap items-start justify-between gap-3", phoneRow && "max-md:flex-nowrap max-md:items-center max-md:gap-2")}>
        <div className={cn("min-w-0", stowed ? "max-sm:flex-1 max-sm:self-center" : "max-sm:w-full")}>
          {/* En escritorio el grupo ya se lee en el menú y en la ruta de arriba. */}
          {module ? <p data-phone-extra={stowed ? "" : undefined} className="kicker mb-1 lg:hidden">{module}</p> : null}
          {back ? (
            <Link
              href={back.href}
              className="-ml-1 mb-1 inline-flex min-h-7 items-center gap-1 rounded-md px-1 text-[13px] font-medium text-text-2 hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> {back.label}
            </Link>
          ) : null}
          <h1 className="truncate text-xl font-semibold leading-tight tracking-[-0.02em]">
            {title}
          </h1>
          {description ? (
            <div data-phone-extra={stowed ? "" : undefined} className="mt-1 max-w-3xl text-[13px] leading-relaxed text-text-2">{description}</div>
          ) : null}
        </div>
        {stowed && !lone ? <PhoneOptions active={phoneActive} /> : null}
        {stowed && !lone ? <span data-header-break aria-hidden /> : null}
        {actions ? <div data-phone-extra={stowed && !lone ? "close" : undefined} className={cn("flex min-w-0 flex-wrap items-center gap-2 sm:w-auto", phoneRow ? "max-md:shrink-0 max-md:flex-nowrap max-md:gap-1.5" : lone ? "max-md:[&>button]:h-11 max-md:[&>button]:text-sm" : "w-full")}>{actions}</div> : null}
      </div>
      {children}
    </header>
  );
}
