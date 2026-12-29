import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Lista sin nada que mostrar: qué va aquí, por qué está vacío y qué hacer.
 *
 * Dos casos distintos que no deben decir lo mismo: «todavía no hay nada» lleva
 * el botón para crear lo primero; «tu búsqueda no encontró nada» ofrece quitar
 * el filtro. Si la lista no se pudo leer, no es este panel: es `LoadError`.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-empty-state
      className={cn("content-in flex flex-col items-center justify-center px-6 py-12 text-center", className)}
    >
      {Icon ? (
        <span className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-secondary text-text-2">
          <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden />
        </span>
      ) : null}
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-text-2">{description}</p> : null}
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
