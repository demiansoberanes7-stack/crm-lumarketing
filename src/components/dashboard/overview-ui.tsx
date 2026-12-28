import type { ReactNode } from "react";

export function Panel({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5 shadow-xs">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-bold tracking-[-0.01em]">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-[13px] leading-snug text-text-2">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

export function Metric({
  icon,
  label,
  value,
  hint,
  detail,
  wide = false,
}: {
  icon?: ReactNode;
  label: string;
  value: string;
  hint: ReactNode;
  detail?: string;
  /** En el teléfono ocupa las dos columnas: montos largos. */
  wide?: boolean;
}) {
  return (
    <div className={`min-w-0 rounded-xl border border-border bg-card p-4 shadow-xs transition-shadow duration-200 hover:shadow-sm ${wide ? "col-span-2 sm:col-span-1" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-[13px] font-semibold leading-tight text-foreground">{label}</p>
        {icon && (
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-subtle text-text-2">{icon}</span>
          </div>
        )}
      </div>
      <p className="mt-2 break-words text-[28px] font-bold leading-none tracking-[-0.02em] tabular-nums">
        {value}
      </p>
      <div className="mt-2 text-[12.5px] leading-snug text-text-2">{hint}</div>
      {detail && <p className="mt-1 text-[12.5px] leading-snug text-text-2">{detail}</p>}
    </div>
  );
}
