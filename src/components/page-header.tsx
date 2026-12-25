import type { ReactNode } from "react";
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
 * En el teléfono las acciones se guardan detrás de «Opciones» (`PhoneOptions`).
 */
export function PageHeader({
  module,
  title,
  description,
  actions,
  children,
  className,
  phoneExtras,
  phoneActive,
}: {
  /** Ruta de contexto, p. ej. «Comercial · Cotizador». */
  module?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** Con `true`, la pantalla marca más cosas con `data-phone-extra`; con `false`, nada se guarda. */
  phoneExtras?: boolean;
  /** Hay un filtro puesto que en el teléfono no se ve. */
  phoneActive?: boolean;
}) {
  const stowed = phoneExtras ?? Boolean(actions);
  return (
    <header
      className={cn(
        "shrink-0 border-b bg-background px-4 py-3 sm:px-6 sm:py-3.5",
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className={cn("min-w-0", stowed ? "max-sm:flex-1 max-sm:self-center" : "max-sm:w-full")}>
          {module ? <p data-phone-extra={stowed ? "" : undefined} className="kicker">{module}</p> : null}
          <h1 className="mt-1 truncate text-[19px] font-semibold leading-tight tracking-[-0.02em]">
            {title}
          </h1>
          {description ? (
            <div data-phone-extra={stowed ? "" : undefined} className="mt-1 text-[12.5px] text-text-2">{description}</div>
          ) : null}
        </div>
        {stowed ? <PhoneOptions active={phoneActive} /> : null}
        {actions ? <div data-phone-extra={stowed ? "close" : undefined} className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">{actions}</div> : null}
      </div>
      {children}
    </header>
  );
}
