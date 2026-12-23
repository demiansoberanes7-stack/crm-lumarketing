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
          <h3 className="text-[14px] font-semibold tracking-[-0.01em]">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-[12px] text-text-2">{subtitle}</p> : null}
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
}: {
  icon?: ReactNode;
  label: string;
  value: string;
  hint: string;
  detail?: string;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-xs transition-shadow duration-200 hover:shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-[12px] font-medium text-text-2">{label}</p>
        {icon && (
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-subtle text-text-2">{icon}</span>
          </div>
        )}
      </div>
      <p className="mt-2 break-words text-[24px] font-semibold leading-none tracking-[-0.02em]">
        {value}
      </p>
      <p className="mt-1.5 text-[11.5px] text-text-3">{hint}</p>
      {detail && <p className="mt-1 text-[10.5px] text-text-3">{detail}</p>}
    </div>
  );
}
