import { formatMoneyCents } from "@/lib/money";
import { LIMITS, PERIODS, type LimitKind, type PlanLimits, type Usage } from "@/lib/saas";

export const shortDate = (date: string) => new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
export const price = (item: { priceCents: number; currency: string; period: keyof typeof PERIODS }) => item.priceCents === 0 ? "Gratis" : `${formatMoneyCents(item.priceCents, item.currency)} ${PERIODS[item.period]}`;

export function UsageBars({ usage, limits }: { usage: Usage; limits: PlanLimits | null }) {
  return <ul className="space-y-2.5">{(Object.keys(LIMITS) as LimitKind[]).map((kind) => {
    const max = limits?.[kind] ?? null;
    const full = max !== null && usage[kind] >= max;
    return (
      <li key={kind} className="text-sm">
        <div className="flex justify-between gap-3"><span className="text-text-2">{LIMITS[kind].label}</span><strong className={full ? "tabular-nums text-danger-text" : "tabular-nums"}>{usage[kind].toLocaleString("es-MX")}{max !== null && ` de ${max.toLocaleString("es-MX")}`}</strong></div>
        {max !== null && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-accent" aria-hidden><div className={`h-full rounded-full ${full ? "bg-danger-text" : "bg-brand"}`} style={{ width: `${Math.min(100, (usage[kind] / max) * 100)}%` }} /></div>}
      </li>
    );
  })}</ul>;
}
