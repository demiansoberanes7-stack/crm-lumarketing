import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Cabecera común de módulo.
 *
 * Antes cada pantalla repetía su propio `<header>` con el título de 17 px en
 * negrita: mismo contenido, cinco paddings distintos. Aquí el contexto del
 * módulo (`kicker`), el título, una línea de descripción y las acciones viven
 * en un solo sitio. `children` recibe la fila extra que algunas pantallas
 * necesitan (pestañas, filtros), para no volver a duplicar el borde.
 */
export function PageHeader({
  module,
  title,
  description,
  back,
  actions,
  children,
  className,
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
}) {
  return (
    <header
      className={cn(
        "shrink-0 border-b bg-background px-4 py-3 sm:px-6 sm:py-3.5",
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-sm:w-full">
          {/* En escritorio el grupo ya se lee en el menú y en la ruta de arriba. */}
          {module ? <p className="kicker mb-1 lg:hidden">{module}</p> : null}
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
            <div className="mt-1 max-w-3xl text-[13px] leading-relaxed text-text-2">{description}</div>
          ) : null}
        </div>
        {actions ? <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">{actions}</div> : null}
      </div>
      {children}
    </header>
  );
}
