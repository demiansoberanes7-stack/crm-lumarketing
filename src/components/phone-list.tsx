import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { DataFields } from "@/components/ui/data-fields";
import { cn } from "@/lib/utils";

/** Lista de un módulo en el teléfono: una sola tarjeta con renglones. */
export function PhoneList({ children, className, ...props }: { children: ReactNode; className?: string } & Record<`data-${string}`, string>) {
  return <ul className={cn("divide-y overflow-hidden rounded-[16px] border bg-card shadow-xs", className)} {...props}>{children}</ul>;
}

const TONES = {
  neutral: "bg-accent text-foreground",
  success: "bg-success-tint text-success-text",
  warning: "bg-warning-tint text-warning-text",
  danger: "bg-danger-tint text-danger-text",
  info: "bg-info-tint text-info-text",
} as const;
export type PillTone = keyof typeof TONES;

export function Pill({ tone = "neutral", children }: { tone?: PillTone; children: ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", TONES[tone])}>{children}</span>;
}

/**
 * Renglón: icono, nombre, una línea de datos, etiquetas y, a la derecha, el
 * número que importa. `action` queda fuera del renglón para tener su propio
 * toque; `children` aparece debajo, cuando el renglón se despliega.
 */
export function PhoneRow({ icon: Icon, iconTone, lead, title, sub, fields, pills, value, valueNote, valueTone, label, expanded, onOpen, href, action, children }: {
  icon?: LucideIcon;
  /** Color del icono y su fondo. */
  iconTone?: string;
  /** En lugar del icono, por ejemplo un avatar. */
  lead?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  /** Datos con etiqueta: van debajo del nombre y del número, a todo el ancho. */
  fields?: ComponentProps<typeof DataFields>["items"];
  pills?: ReactNode;
  value?: ReactNode;
  valueNote?: ReactNode;
  valueTone?: string;
  /** Lo que lee el lector de pantalla. */
  label?: string;
  expanded?: boolean;
  onOpen?: () => void;
  href?: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const body = (
    <>
      {lead ?? (Icon ? <span className={cn("grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[12px] bg-accent text-text-2", iconTone, fields && "self-start")}><Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden /></span> : null)}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block break-words text-[15px] font-semibold leading-snug">{title}</span>
            {sub ? <span className="block break-words text-[13px] leading-snug text-text-2">{sub}</span> : null}
            {pills && !fields ? <span className="mt-1.5 flex flex-wrap gap-1.5">{pills}</span> : null}
          </span>
          {value != null ? (
            <span className="max-w-[50%] shrink-0 text-right">
              <span className={cn("block whitespace-nowrap text-[15px] font-semibold tabular-nums", valueTone)}>{value}</span>
              {valueNote ? <span className="block text-[13px] leading-snug text-text-2">{valueNote}</span> : null}
            </span>
          ) : null}
        </span>
        {fields ? <DataFields layout="lines" className="mt-1" items={fields} /> : null}
        {pills && fields ? <span className="mt-1.5 flex flex-wrap gap-1.5">{pills}</span> : null}
      </span>
    </>
  );
  const style = "flex min-h-16 w-full min-w-0 flex-1 items-center gap-3 px-3.5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-accent";
  return (
    <li>
      <div className="flex items-center">
        {href ? <Link href={href} aria-label={label} className={style}>{body}</Link>
          : onOpen ? <button type="button" aria-label={label} aria-expanded={expanded} onClick={onOpen} className={style}>{body}</button>
            : <div className={style}>{body}</div>}
        {action ? <div className="shrink-0 pr-2">{action}</div> : null}
      </div>
      {children}
    </li>
  );
}
