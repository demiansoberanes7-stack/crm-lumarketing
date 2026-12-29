import type { ComponentPropsWithoutRef, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { FieldMarks } from "@/components/ui/field-icon";
import { cn } from "@/lib/utils";

/**
 * Piezas de las fichas de información (prospecto, cita, tarea, proyecto y
 * proveedor): arriba el dato principal con su icono o su fecha, y debajo cada
 * grupo de datos en bloques claros. Los colores salen de la marca del negocio.
 */

const TILE = "grid shrink-0 place-items-center";

/** Icono blanco sobre el color de la marca: encabeza un grupo. */
export function RecordIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span className={cn(TILE, "h-10 w-10 rounded-[12px] bg-brand text-brand-fg max-md:h-8 max-md:w-8 max-md:rounded-[10px]", className)} aria-hidden>
      <Icon className="h-5 w-5 max-md:h-4 max-md:w-4" strokeWidth={1.9} />
    </span>
  );
}

/** El día en un cuadro, como hoja de calendario. */
export function DateTile({ top, day, tone }: { top: string; day: ReactNode; tone?: "danger" }) {
  return (
    <span className={cn(TILE, "h-16 w-16 content-center rounded-[14px]", tone === "danger" ? "bg-danger-tint text-danger-text" : "bg-brand-tint text-brand-text")} aria-hidden>
      <span className="text-xs font-semibold uppercase leading-none">{top}</span>
      <span className="mt-1 text-[26px] font-bold leading-none tabular-nums">{day}</span>
    </span>
  );
}

/** Tarjeta de arriba: lo primero que se busca al abrir la ficha. */
export function RecordHero({ lead, children, aside, footer, className, ...props }: {
  /** `DateTile` o `RecordIcon`. */
  lead?: ReactNode;
  aside?: ReactNode;
  /** Etiquetas de estado. */
  footer?: ReactNode;
} & ComponentPropsWithoutRef<"div">) {
  return (
    <div {...props} className={cn("rounded-[18px] border border-brand-soft bg-card p-3.5 shadow-xs", className)}>
      <div className="flex items-center gap-3.5">
        {lead}
        <div className="min-w-0 flex-1">{children}</div>
        {aside && <div className="shrink-0 text-right">{aside}</div>}
      </div>
      {footer && <div className="mt-3 flex flex-wrap gap-1.5">{footer}</div>}
    </div>
  );
}

/** Grupo de datos: icono, título y sus bloques. */
export function RecordSection({ icon, title, aside, children, className, ...props }: {
  icon: LucideIcon;
  title: string;
  aside?: ReactNode;
} & Omit<ComponentPropsWithoutRef<"section">, "title">) {
  return (
    <section {...props} className={cn("record-section", className)}>
      <div className="mb-2.5 flex items-center gap-3">
        <RecordIcon icon={icon} />
        <h3 className="min-w-0 flex-1 text-base font-bold max-md:text-sm">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * Cada dato en su tarjeta: icono a la izquierda, el valor y debajo su nombre.
 * Los hijos son `InlineField`, `EditableField` o `RecordItem`; los largos, con
 * `col-span-full`, a todo lo ancho.
 */
export function RecordGrid({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={cn("record-grid", className)} />;
}

/** Un dato que no usa los campos de siempre: un enlace, o algo que se corrige con su propio buscador. */
export function RecordItem({ label, onEdit, editLabel, className, children }: {
  label: string;
  onEdit?: () => void;
  editLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div data-editable={onEdit ? "" : undefined} data-readonly={onEdit ? undefined : ""} className={className}>
      <FieldMarks label={label} go={onEdit && "edit"} />
      <p data-field-label>{label}</p>
      <div data-field-value>{children}</div>
      {onEdit && <button type="button" aria-label={editLabel} onClick={onEdit} className="absolute" />}
    </div>
  );
}
