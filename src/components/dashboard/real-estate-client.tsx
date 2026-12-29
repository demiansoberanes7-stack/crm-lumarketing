"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Building2, CalendarClock, Handshake, KeyRound, Percent, Wallet } from "lucide-react";
import type { RealEstateResponse } from "@/app/api/dashboard/inmobiliario/route";
import { GroupedBars } from "@/components/dashboard/lazy-charts";
import { Metric, Panel } from "@/components/dashboard/overview-ui";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { Fold } from "@/components/trace/trace-ui";
import { Button } from "@/components/ui/button";
import { DataFields } from "@/components/ui/data-fields";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoneyCents } from "@/lib/money";
import { EXPIRING_DAYS, MIN_COMPARABLES, QUIET_DAYS, type Money } from "@/lib/real-estate";
import { cn } from "@/lib/utils";

const PERIODS = [["30d", "30 días"], ["90d", "90 días"], ["1y", "1 año"]] as const;
const selectClass = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-background pl-3 pr-9 text-sm font-medium";
const count = (value: number) => value.toLocaleString("es-MX");
const money = (cents: number, currency = "MXN") => formatMoneyCents(cents, currency) ?? "Sin datos";
/** Cada moneda por su lado: nunca se suman ni se convierten. */
const moneys = (rows: Money[]) => (rows.length ? rows.map((row) => money(row.cents, row.currency)).join(" y ") : "Sin datos");
const days = (value: number) => `${count(value)} ${value === 1 ? "día" : "días"}`;
const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toLocaleString("es-MX")}%`;
const monthName = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("es-MX", { month: "short", year: "numeric", timeZone: "UTC" });
const dateName = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-3 text-sm text-text-2">{children}</p>;
}

/** Lista que enseña los primeros y abre el resto. */
function Rows<T>({ rows, limit = 6, children }: { rows: T[]; limit?: number; children: (row: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="divide-y rounded-lg border">{(all ? rows : rows.slice(0, limit)).map(children)}</ul>
      {rows.length > limit && <button type="button" className="min-h-11 text-sm font-semibold underline" onClick={() => setAll(!all)}>{all ? "Ver menos" : `Ver los ${rows.length}`}</button>}
    </>
  );
}

function GoalsForm({ data, onSaved }: { data: RealEstateResponse; onSaved: () => void }) {
  const goals = data.goals!;
  const text = (cents: number | null | undefined) => (cents ? String(cents / 100) : "");
  const [team, setTeam] = useState(text(goals.teamCents));
  const [people, setPeople] = useState<Record<string, string>>(() => Object.fromEntries(data.scope.advisors.map((item) => [item.id, text(goals.advisors[item.id])])));
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState("");
  const cents = (value: string) => { const number = Math.round(Number(value) * 100); return number > 0 ? number : null; };
  async function save(event: FormEvent) {
    event.preventDefault();
    setState("saving"); setError("");
    const body = { teamCents: cents(team), advisors: Object.fromEntries(Object.entries(people).flatMap(([id, value]) => { const amount = cents(value); return amount ? [[id, amount]] : []; })) };
    const res = await fetch("/api/dashboard/inmobiliario", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (res?.ok) { setState("saved"); onSaved(); return; }
    const answer = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
    setError(answer?.error?.message ?? "No se guardaron las metas. Revisa tu conexión e intenta otra vez.");
    setState("idle");
  }
  const field = (id: string, label: string, value: string, set: (value: string) => void) => (
    <div key={id} className="min-w-0 space-y-1.5"><Label htmlFor={`meta-${id}`}>{label}</Label><NumberInput id={`meta-${id}`} value={value} min={0} max={1e12} placeholder="Sin meta" onValueChange={(next) => { set(next); setState("idle"); }} /></div>
  );
  return (
    <form onSubmit={(event) => void save(event)} className="space-y-3 pt-2" data-goals>
      <p className="text-[13px] text-text-2">Cuánto se quiere vender cada mes, en pesos. La meta se repite hasta que la cambies; déjala vacía para quitarla.</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {field("equipo", "Todo el equipo", team, setTeam)}
        {data.scope.advisors.map((item) => field(item.id, item.name, people[item.id] ?? "", (value) => setPeople((current) => ({ ...current, [item.id]: value }))))}
      </div>
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      <Button type="submit" className="min-h-11" disabled={state === "saving"}>{state === "saving" ? "Guardando…" : state === "saved" ? "Metas guardadas" : "Guardar metas"}</Button>
    </form>
  );
}

const GLOSSARY: [string, string][] = [
  ["Cierres", "Los que se registran en la ficha del cliente con una propiedad del inventario, en la fecha en que se cerraron. Los anulados no cuentan."],
  ["Vendido y rentado", "Van por separado, porque una renta es un monto mensual. Se toma la operación escrita en la propiedad."],
  ["Ganancia", "Lo que el negocio cobra por la operación, según las cuentas por cobrar ligadas al cierre. No incluye gastos."],
  ["Precio de lista contra cierre", "Solo cierres que salieron de una negociación, que es donde queda guardado el precio de lista de ese momento."],
  ["Precio por m²", `Propiedades disponibles con superficie capturada. Un terreno usa su terreno; lo demás, lo construido. Se señala lo que se aparta 20% o más de la mediana, con al menos ${MIN_COMPARABLES} parecidas.`],
  ["Sin movimiento", `Disponibles que llevan ${QUIET_DAYS} días o más sin una negociación ni una oportunidad nueva.`],
  ["Lo que viene", "Promedio de los tres últimos meses completos. El rango va del mes más bajo al más alto de los últimos seis. Es una referencia, no una promesa."],
  ["Otras monedas", "Cada moneda se muestra aparte. No se convierte ni se suma."],
];

/** Cierres, precios, rentas y metas del inventario inmobiliario. */
export function RealEstateClient() {
  const [data, setData] = useState<RealEstateResponse | null>(null);
  const [period, setPeriod] = useState("90d");
  const [advisor, setAdvisor] = useState("");
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const again = useCallback(() => setRetry((n) => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/dashboard/inmobiliario?${new URLSearchParams({ period, ...(advisor ? { asesor: advisor } : {}) })}`, { signal: controller.signal })
      .then(async (res) => { if (!res.ok) throw new Error("inmobiliario"); setData((await res.json()) as RealEstateResponse); setFailed(false); setLoading(false); })
      .catch(() => { if (!controller.signal.aborted) { setFailed(true); setLoading(false); } });
    return () => controller.abort();
  }, [period, advisor, retry]);

  const next = data?.forecast.next;
  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto" data-real-estate>
      <PageHeader back={{ href: "/dashboard", label: "Dashboard" }} title="Inmobiliario" description="Cierres, precios, rentas y metas de tus propiedades." />
      <div className="space-y-4 p-4 sm:p-6">
        <section aria-label="Filtros" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <select aria-label="Período" className={selectClass} value={period} onChange={(event) => setPeriod(event.target.value)}>{PERIODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
          {data?.scope.canFilter && <select aria-label="Ver por asesor" className={selectClass} value={advisor} onChange={(event) => setAdvisor(event.target.value)}><option value="">Todos los asesores</option>{data.scope.advisors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
        </section>
        {failed ? <LoadError message="No se pudieron leer las cifras inmobiliarias." onRetry={again} /> : !data ? (
          <div role="status" className="space-y-4"><span className="sr-only">Cargando…</span><Skeleton className="h-44 rounded-xl" /><Skeleton className="h-80 rounded-xl" /></div>
        ) : (
          <div className={cn("space-y-4 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" data-real-estate-totals>
              <Metric icon={<Handshake className="h-4 w-4" />} label="Cierres" value={count(data.closings)} hint={`${count(data.previousClosings)} en el período anterior`} />
              <Metric icon={<CalendarClock className="h-4 w-4" />} label="Días para cerrar" value={data.medianDaysToClose === null ? "Sin datos" : count(data.medianDaysToClose)} hint="Mediana desde que se dio de alta la propiedad" />
              <Metric wide icon={<Building2 className="h-4 w-4" />} label="Vendido" value={moneys(data.sold)} hint={data.withoutAmount ? `${count(data.withoutAmount)} ${data.withoutAmount === 1 ? "cierre sin monto" : "cierres sin monto"}` : data.unknownOperation.length ? `Sin operación escrita: ${moneys(data.unknownOperation)}` : "Precio de las ventas cerradas"} />
              <Metric wide icon={<KeyRound className="h-4 w-4" />} label="Rentado" value={moneys(data.rented)} hint="Renta mensual de los cierres en renta" />
              {data.earned && <Metric wide icon={<Wallet className="h-4 w-4" />} label="Ganancia" value={moneys(data.earned)} hint={data.collected?.length ? `${moneys(data.collected)} ya cobrado` : "Se captura al registrar el cierre"} />}
              <Metric icon={<Percent className="h-4 w-4" />} label="Lista contra cierre" value={data.gap.medianPercent === null ? "Sin datos" : signed(data.gap.medianPercent)} hint={data.gap.samples ? `Mediana de ${count(data.gap.samples)} ${data.gap.samples === 1 ? "negociación" : "negociaciones"}` : "Sale de las negociaciones aceptadas"} />
              <Metric icon={<Building2 className="h-4 w-4" />} label="Disponibles hoy" value={count(data.inventory.available)} hint={data.inventory.medianDays === null ? "Sin propiedades disponibles" : `${days(data.inventory.medianDays)} en inventario, por lo general`} />
            </div>
            {data.closingsWithoutProperty > 0 && <p className="rounded-lg border border-warning-soft bg-warning-tint px-3 py-2.5 text-sm text-warning-text">{data.closingsWithoutProperty === 1 ? "Un cierre del período no tiene propiedad ligada y no se cuenta aquí." : `${count(data.closingsWithoutProperty)} cierres del período no tienen propiedad ligada y no se cuentan aquí.`}</p>}

            <Panel title="Meta del mes" subtitle={data.scope.advisorId ? "Lo vendido por esta persona en el mes, en pesos" : "Lo vendido por todo el equipo en el mes, en pesos"}>
              {data.goal.goalCents === null ? <Empty>{money(data.goal.monthCents)} vendidos este mes. Aún no hay una meta.</Empty> : (
                <div data-goal-progress>
                  <p className="text-sm"><strong className="tabular-nums">{money(data.goal.monthCents)}</strong> de {money(data.goal.goalCents)}, {data.goal.percent}%</p>
                  <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, data.goal.percent ?? 0)}%` }} /></div>
                </div>
              )}
              {data.goals && <details className="mt-2"><Fold className="min-h-11 w-fit">Cambiar metas</Fold><GoalsForm data={data} onSaved={again} /></details>}
            </Panel>

            <div className="grid gap-4 xl:grid-cols-2">
              <Panel title="Propiedades sin movimiento" subtitle={`${QUIET_DAYS} días o más sin negociación ni oportunidad nueva`}>
                {data.quiet.length === 0 ? <Empty>{data.inventory.available ? "Todas tuvieron movimiento o son recientes." : "Sin propiedades disponibles."}</Empty> : <Rows rows={data.quiet}>{(row) => (
                  <li key={row.id} className="space-y-2 px-3 py-3" data-quiet><p className="break-words text-sm font-semibold">{row.name}</p><DataFields columns={2} items={[{ label: "Sin movimiento", value: days(row.days) }, { label: "Vistas en la web, 30 días", value: count(row.views) }]} /></li>
                )}</Rows>}
                {data.quiet.length > 0 && <Link href="/catalog" className="inline-flex min-h-11 items-center text-sm font-semibold underline">Abrir el inventario</Link>}
              </Panel>
              <Panel title="Propiedades para tus prospectos" subtitle="Según el presupuesto y la zona que dejaron. Revisa antes de enviarlas.">
                {data.matches.length === 0 ? <Empty>Aparecen cuando un prospecto tiene presupuesto o zona en su ficha y hay algo disponible que le quede.</Empty> : <Rows rows={data.matches} limit={4}>{(row) => (
                  <li key={row.id} className="px-3 py-3" data-match>
                    <Link href={`/prospectos?contact=${row.id}`} className="inline-flex min-h-8 items-center break-words text-sm font-semibold underline">{row.name}</Link>
                    <ul className="mt-1 space-y-2">{row.options.map((item) => <li key={item.id} className="text-[13px]"><p className="break-words font-medium">{item.name}, {money(item.priceCents, item.currency)}</p><p className="text-text-2">{item.reasons.join(", ")}</p></li>)}</ul>
                  </li>
                )}</Rows>}
              </Panel>
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              <Panel title="Precio por m²" subtitle="De lo que hoy está disponible">
                {data.price.groups.length === 0 ? <Empty>{data.price.withoutArea ? "Captura la superficie de tus propiedades para comparar sus precios." : "Sin propiedades disponibles con precio."}</Empty> : <Rows rows={data.price.groups}>{(row) => (
                  <li key={`${row.label}${row.currency}`} className="space-y-2 px-3 py-3" data-price-group><p className="break-words text-sm font-semibold">{row.label}</p><DataFields columns={4} items={[{ label: "Propiedades", value: count(row.samples) }, { label: "Mediana", value: money(row.medianCents, row.currency) }, { label: "Más bajo", value: money(row.lowCents, row.currency) }, { label: "Más alto", value: money(row.highCents, row.currency) }]} /></li>
                )}</Rows>}
                {data.price.groups.length > 0 && data.price.withoutArea > 0 && <p className="mt-2 text-[13px] text-text-2">{data.price.withoutArea === 1 ? "Una propiedad no entra porque le falta la superficie." : `${count(data.price.withoutArea)} propiedades no entran porque les falta la superficie.`}</p>}
                {data.price.flags.length > 0 && <div className="mt-4 space-y-2"><h4 className="text-sm font-bold">Conviene revisar su precio</h4><Rows rows={data.price.flags}>{(row) => (
                  <li key={row.id} className="space-y-2 px-3 py-3" data-price-flag><p className="break-words text-sm font-semibold">{row.name}</p><DataFields columns={3} items={[{ label: "Su m²", value: money(row.perMeterCents, row.currency) }, { label: "Las parecidas", value: money(row.medianCents, row.currency) }, { label: "Diferencia", value: signed(row.percent), tone: "text-warning-text" }]} /></li>
                )}</Rows></div>}
              </Panel>
              <Panel title="Precio de lista contra cierre" subtitle="Promedio de las negociaciones cerradas en el período">
                {data.gap.groups.length === 0 ? <Empty>Aparece al registrar el cierre de una negociación aceptada.</Empty> : <Rows rows={data.gap.groups}>{(row) => (
                  <li key={`${row.label}${row.currency}`} className="space-y-2 px-3 py-3" data-gap><p className="break-words text-sm font-semibold">{row.label}</p><DataFields columns={4} items={[{ label: "Cierres", value: count(row.samples) }, { label: "De lista", value: money(row.askingCents, row.currency) }, { label: "De cierre", value: money(row.closedCents, row.currency) }, { label: "Diferencia", value: signed(row.percent) }]} /></li>
                )}</Rows>}
              </Panel>
            </div>

            <Panel title="Rentas" subtitle={`Contratos vigentes, y los que vencen en ${EXPIRING_DAYS} días o tienen cobros atrasados`}>
              {data.rentals.active === 0 ? <Empty>Sin contratos de renta vigentes.</Empty> : <div className="space-y-3">
                <DataFields columns={2} items={[{ label: "Contratos vigentes", value: count(data.rentals.active) }, { label: "Renta mensual", value: moneys(data.rentals.monthly) }]} />
                {data.rentals.attention.length === 0 ? <Empty>Ninguno necesita atención.</Empty> : <Rows rows={data.rentals.attention}>{(row) => (
                  <li key={row.id} className="space-y-2 px-3 py-3" data-rental><p className="break-words text-sm font-semibold">{row.name}</p><DataFields columns={4} items={[{ label: "Inquilino", value: row.tenant }, { label: "Termina", value: dateName(row.endDate) }, { label: "Plazo", value: row.days < 0 ? `Venció hace ${days(-row.days)}` : row.days === 0 ? "Vence hoy" : `Faltan ${days(row.days)}`, tone: row.days < 0 ? "text-danger-text" : undefined }, { label: "Cobros", value: row.overdue ? "Atrasados" : "Al corriente", tone: row.overdue ? "text-danger-text" : undefined }]} /></li>
                )}</Rows>}
              </div>}
            </Panel>

            {data.advisors.length > 0 && <Panel title="Por asesor" subtitle="Cierres del período y avance de su meta del mes">
              <Rows rows={data.advisors} limit={8}>{(row) => (
                <li key={row.id ?? "sin"} className="space-y-2 px-3 py-3" data-advisor-row><p className="break-words text-sm font-semibold">{row.name}</p><DataFields columns={4} items={[{ label: "Cierres", value: count(row.closings) }, { label: "Vendido", value: moneys(row.sold) }, row.rented.length > 0 && { label: "Rentado", value: moneys(row.rented) }, data.scope.money && { label: "Ganancia", value: moneys(row.earned) }, { label: "Meta del mes", value: row.goalCents === null ? "Sin meta" : `${money(row.monthCents)} de ${money(row.goalCents)}` }]} /></li>
              )}</Rows>
            </Panel>}

            <Panel title="Lo que viene" subtitle="Una referencia a partir de tus cierres, no una promesa">
              {next ? <DataFields columns={4} className="mb-4" items={[{ label: "Mes", value: monthName(next.month) }, { label: "Cierres", value: `Cerca de ${count(next.count)}, entre ${count(next.lowCount)} y ${count(next.highCount)}` }, next.highCents > 0 && { label: "Venta en pesos", value: `Cerca de ${money(next.soldCents)}` }, next.highCents > 0 && { label: "Rango", value: `De ${money(next.lowCents)} a ${money(next.highCents)}` }]} />
                : <Empty>Hacen falta cierres en al menos 3 de los últimos 6 meses completos para dar una referencia.</Empty>}
              {data.forecast.monthsWithClosings > 0 && <GroupedBars data={data.forecast.months.map((row) => ({ mes: monthName(row.month), count: row.count }))} nameKey="mes" series={[{ key: "count", label: "Cierres por mes" }]} />}
            </Panel>

            <Panel title="De dónde sale cada número"><details><Fold className="min-h-11">Ver las reglas</Fold><dl className="space-y-3 pt-2 text-sm">{GLOSSARY.map(([term, rule]) => <div key={term}><dt className="font-semibold">{term}</dt><dd className="text-text-2">{rule}</dd></div>)}</dl></details><p className="mt-1 text-[13px] text-text-2">{data.label}. El embudo, el origen y la primera respuesta están en el Dashboard.</p></Panel>
          </div>
        )}
      </div>
    </div>
  );
}
