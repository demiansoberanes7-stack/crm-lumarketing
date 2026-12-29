"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { TraceResponse } from "@/app/api/trazabilidad/route";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { Panel } from "@/components/dashboard/overview-ui";
import { DataFields } from "@/components/ui/data-fields";
import { Skeleton } from "@/components/ui/skeleton";
import { EVIDENCE_LABELS, EVIDENCE_NOTES, type Evidence } from "@/lib/attribution";
import type { TraceAlert, TraceIndicator, TraceRow } from "@/lib/trace-report";
import { cn } from "@/lib/utils";
import { ProjectsTab } from "./projects-tab";
import { QualityTab } from "./quality-tab";
import { count, Figure, money, percent, RecordsPanel } from "./trace-ui";

const TABS = [["resumen", "Resumen"], ["campanas", "Campañas"], ["vendedores", "Vendedores"], ["proyectos", "Proyectos"], ["calidad", "Calidad de datos"]] as const;
type Tab = (typeof TABS)[number][0];
const PERIODS = [["7d", "7 días"], ["30d", "30 días"], ["90d", "90 días"], ["1y", "1 año"], ["fechas", "Elegir fechas"]] as const;
const FILTERS = ["period", "desde", "hasta", "asesor", "fuente", "campana", "cliente", "producto", "proyecto", "modelo"] as const;
type FilterKey = (typeof FILTERS)[number];
const selectClass = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-background pl-3 pr-9 text-sm font-medium";
const ALERT_TONE: Record<TraceAlert["tone"], string> = { danger: "border-danger-soft bg-danger-tint text-danger-text", warning: "border-warning-soft bg-warning-tint text-warning-text", success: "border-success-soft bg-success-tint text-success-text", info: "border-info-soft bg-info-tint text-info-text" };

const GLOSSARY: [string, string][] = [
  ["Prospectos", "Contactos que se crearon en el período, sin los archivados ni los de prueba."],
  ["Clientes y ventas", "Una venta es una cotización aceptada o una negociación cerrada, en la fecha en que pasó. Quien solo tiene la marca de cierre cuenta como venta sin monto."],
  ["Contratado", "Total de esas ventas en pesos. No es dinero recibido."],
  ["Cobrado", "Pagos registrados en Crédito y Balance con fecha del período. Cada pago se cuenta una vez."],
  ["Inversión", "Lo que reportan Meta Ads y Google Ads. El CRM no la calcula ni la supone."],
  ["Costo por prospecto y por cliente", "Inversión entre los prospectos, o los clientes con venta, de las campañas que sí reportan inversión."],
  ["Retorno", "Cobrado de esas campañas entre su inversión. Un 3 quiere decir tres pesos cobrados por cada peso invertido."],
  ["Campaña que lo trajo", "La del primer anuncio o enlace con campaña que tocó el contacto. «Campaña del cierre» es la del último antes de la venta. No hay plazo de vencimiento."],
];

type Open = { title: string; indicator: TraceIndicator; extra?: Record<string, string> };

function Rows({ rows, kind, access, onOpen }: { rows: TraceRow[]; kind: "campana" | "anuncio" | "grupo_fuente" | "grupo_asesor"; access: { money: boolean; invest: boolean }; onOpen: (open: Open) => void }) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return <p className="py-4 text-sm text-text-2">{kind === "anuncio" ? "Ningún contacto del período trae el número de su anuncio." : "Sin registros en el período."}</p>;
  const link = (label: string, value: number, indicator: TraceIndicator, row: TraceRow) => ({ label, value: value > 0 ? <button type="button" className="min-h-8 font-semibold underline" aria-label={`${label} de ${row.name}: ${value}`} onClick={() => onOpen({ title: `${label} de ${row.name}`, indicator, extra: { [kind]: row.key } })}>{count(value)}</button> : "0" });
  const spend = access.invest && kind === "campana";
  return (
    <>
      <ul className="divide-y rounded-lg border">{(all ? rows : rows.slice(0, 10)).map((row) => (
        <li key={row.key} className="space-y-2 px-3 py-3" data-trace-row={row.key}>
          <div><p className="break-words text-sm font-semibold">{row.name}</p>{row.parent && <p className="break-words text-[13px] text-text-2">{row.parent}</p>}</div>
          <DataFields columns={4} items={[
            link("Prospectos", row.prospects, "prospectos", row), { label: "Calificados", value: count(row.qualified) }, { label: "Con cotización", value: count(row.quoted) }, link("Ventas", row.sales, "ventas", row),
            { label: "Contratado", value: money(row.contractedCents) }, access.money && { label: "Cobrado", value: money(row.collectedCents) },
            spend && { label: "Inversión", value: money(row.spendCents, row.currency ?? "MXN") }, spend && { label: "Costo por prospecto", value: money(row.costPerLeadCents, row.currency ?? "MXN") }, spend && { label: "Costo por cliente", value: money(row.costPerCustomerCents, row.currency ?? "MXN") }, spend && { label: "Retorno", value: row.roas === null ? "Sin datos" : `${row.roas} por 1` },
            kind === "grupo_asesor" && { label: "Días hasta la venta", value: (row as TraceRow & { medianDays?: number | null }).medianDays ?? "Sin datos" }, kind === "grupo_asesor" && { label: "Conversión", value: percent(row.sales, row.prospects) },
          ]} />
        </li>
      ))}</ul>
      {rows.length > 10 && <button type="button" className="min-h-11 text-sm font-semibold underline" onClick={() => setAll(!all)}>{all ? "Ver menos" : `Ver los ${rows.length}`}</button>}
    </>
  );
}

const SPEND: Record<string, string> = { empty: "no reporta inversión en el período", disconnected: "sin conectar", configured: "le falta un dato para leerse", error: "falló la última lectura" };

/** Del anuncio a la venta: campañas, embudo, vendedores, proyectos y calidad de los datos. */
export function TraceClient({ manager }: { manager: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [data, setData] = useState<TraceResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [open, setOpen] = useState<Open | null>(null);
  const [custom, setCustom] = useState(Boolean(params.get("desde")));
  const [dates, setDates] = useState({ desde: params.get("desde") ?? "", hasta: params.get("hasta") ?? "" });
  const value = (key: FilterKey) => params.get(key) ?? "";
  const tab = (TABS.find(([id]) => id === params.get("vista"))?.[0] ?? "resumen") as Tab;
  const query = useMemo(() => { const next = new URLSearchParams(); for (const key of FILTERS) { const item = params.get(key); if (item) next.set(key, item); } return next.toString(); }, [params]);

  const set = (changes: Partial<Record<FilterKey | "vista", string>>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, item] of Object.entries(changes)) { if (item) next.set(key, item); else next.delete(key); }
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/trazabilidad?${query}`, { signal: controller.signal })
      .then(async (res) => { const body = await res.json().catch(() => null); if (!res.ok) throw new Error(body?.error?.message ?? "No se pudo leer el reporte."); setData(body as TraceResponse); setError(""); setLoading(false); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) { setError(cause instanceof Error ? cause.message : "No se pudo leer el reporte."); setLoading(false); } });
    return () => controller.abort();
  }, [query, retry]);

  const tabs = TABS.filter(([id]) => (id !== "proyectos" && id !== "calidad") || manager);
  const active = tabs.some(([id]) => id === tab) ? tab : "resumen";
  const filters = data ? [
    { key: "fuente" as const, label: "Filtrar por fuente", all: "Todas las fuentes", options: data.options.sources.map((name) => ({ id: name, name })) },
    { key: "campana" as const, label: "Filtrar por campaña", all: "Todas las campañas", options: data.options.campaigns.map((item) => ({ id: item.key, name: item.name })) },
    ...(data.scope.canFilter ? [{ key: "asesor" as const, label: "Filtrar por vendedor", all: "Todos los vendedores", options: data.scope.advisors }] : []),
    { key: "cliente" as const, label: "Filtrar por cliente", all: "Todos los clientes", options: data.options.clients },
    { key: "producto" as const, label: "Filtrar por producto", all: "Todos los productos", options: data.options.products.map((name) => ({ id: name, name })) },
    { key: "proyecto" as const, label: "Filtrar por proyecto", all: "Todos los proyectos", options: data.options.projects },
  ] : [];
  const used = filters.filter((item) => value(item.key)).length;
  const access = { money: data?.scope.money ?? false, invest: Boolean(data?.spendState) };
  const totals = data?.totals;
  const currency = totals?.spendCurrency ?? "MXN";
  const compare = (now: number, before: number) => (before === now ? "Igual que en el período anterior" : `${count(before)} en el período anterior`);
  const recordQuery = open && (() => { const next = new URLSearchParams(query); for (const [key, item] of Object.entries(open.extra ?? {})) next.set(key, item); next.set("indicador", open.indicator); return next.toString(); })();

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto" data-trace>
      <PageHeader back={{ href: "/dashboard", label: "Dashboard" }} title="Del anuncio a la venta" description="Qué campaña trajo a cada cliente, cuánto compró, cuánto se cobró y cuánto costó.">
        <div role="group" aria-label="Vista" className="mt-3 flex max-w-full gap-1 overflow-x-auto">
          {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={active === id} onClick={() => set({ vista: id === "resumen" ? "" : id })} className={cn("min-h-11 shrink-0 rounded-lg px-3 text-sm font-medium", active === id ? "bg-brand text-brand-fg" : "text-text-2 hover:bg-accent hover:text-foreground")}>{label}</button>)}
        </div>
      </PageHeader>
      <div className="space-y-4 p-4 sm:p-6">
        {active !== "calidad" && (
          <section aria-label="Filtros" className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <select aria-label="Período" className={selectClass} value={custom ? "fechas" : value("period") || "30d"} onChange={(event) => { const next = event.target.value; setCustom(next === "fechas"); if (next !== "fechas") set({ period: next === "30d" ? "" : next, desde: "", hasta: "" }); }}>{PERIODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
              <select aria-label="Con qué campaña se cuenta" className={selectClass} value={value("modelo") || "adquisicion"} onChange={(event) => set({ modelo: event.target.value === "cierre" ? "cierre" : "" })}><option value="adquisicion">Campaña que lo trajo</option><option value="cierre">Campaña del cierre</option></select>
              {custom && (["desde", "hasta"] as const).map((key) => <label key={key} className="flex min-w-0 items-center gap-2 text-sm font-medium">{key === "desde" ? "Desde" : "Hasta"}<input type="date" className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3" value={dates[key]} onChange={(event) => { const next = { ...dates, [key]: event.target.value }; setDates(next); if (next.desde && next.hasta && next.desde <= next.hasta) set({ ...next, period: "" }); }} /></label>)}
            </div>
            <details open={used > 0 || undefined}>
              <summary className="flex min-h-11 w-fit cursor-pointer items-center text-sm font-semibold">Más filtros{used ? ` (${used})` : ""}</summary>
              <div className="grid gap-3 pt-2 sm:grid-cols-2 xl:grid-cols-3">
                {filters.map((item) => <select key={item.key} aria-label={item.label} className={selectClass} value={value(item.key)} onChange={(event) => set({ [item.key]: event.target.value })}>
                  <option value="">{item.all}</option>
                  {value(item.key) && !item.options.some((option) => option.id === value(item.key)) && <option value={value(item.key)}>Selección sin registros en el período</option>}
                  {item.options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>)}
              </div>
              {used > 0 && <button type="button" className="min-h-11 text-sm font-semibold underline" onClick={() => set(Object.fromEntries(filters.map((item) => [item.key, ""])))}>Quitar filtros</button>}
            </details>
          </section>
        )}
        {active === "calidad" ? <QualityTab /> : error ? <LoadError message={error} onRetry={() => setRetry((n) => n + 1)} /> : !data || !totals ? <div role="status" className="space-y-4"><span className="sr-only">Cargando…</span><Skeleton className="h-44 rounded-xl" /><Skeleton className="h-80 rounded-xl" /></div> : (
          <div className={cn("space-y-4 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
            {active === "resumen" && (<>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-trace-totals>
                <Figure label="Prospectos" value={count(totals.prospects)} hint={compare(totals.prospects, data.previous.prospects)} onOpen={() => setOpen({ title: "Prospectos", indicator: "prospectos" })} />
                <Figure label="Ventas" value={count(totals.sales)} hint={totals.salesWithoutAmount ? `${count(totals.customers)} clientes, ${count(totals.salesWithoutAmount)} sin monto` : compare(totals.sales, data.previous.sales)} onOpen={() => setOpen({ title: "Ventas", indicator: "ventas" })} />
                <Figure wide label="Contratado" value={money(totals.contractedCents)} hint={totals.foreign ? `Sin contar ${count(totals.foreign)} en otra moneda` : `${money(data.previous.contractedCents)} en el período anterior`} onOpen={() => setOpen({ title: "Ventas", indicator: "ventas" })} />
                {access.money && <Figure wide label="Cobrado" value={money(totals.collectedCents)} hint={`${money(data.previous.collectedCents)} en el período anterior`} onOpen={() => setOpen({ title: "Cobros", indicator: "cobros" })} />}
                {access.invest && <><Figure wide label="Inversión" value={money(totals.spendCents, currency)} hint={totals.spendCents === null ? "Meta Ads y Google Ads no la reportan" : "Reportada por las plataformas"} />
                <Figure label="Costo por prospecto" value={money(totals.costPerLeadCents, currency)} hint="De campañas con inversión" />
                <Figure label="Costo por cliente" value={money(totals.costPerCustomerCents, currency)} hint="De campañas con inversión" />
                <Figure label="Retorno" value={totals.roas === null ? "Sin datos" : `${totals.roas} por 1`} hint="Cobrado entre inversión" /></>}
              </div>
              {data.alerts.length > 0 && <Panel title="Lo que conviene revisar"><ul className="space-y-2" data-trace-alerts>{data.alerts.map((alert) => (
                <li key={`${alert.title}${alert.campaign ?? ""}`} className={cn("flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5", ALERT_TONE[alert.tone])}>
                  <span className="min-w-0 flex-1 basis-60"><strong className="block break-words text-sm font-semibold">{alert.title}</strong><span className="block break-words text-[13px]">{alert.detail}</span></span>
                  {alert.indicator && <button type="button" className="min-h-11 text-sm font-semibold underline" onClick={() => setOpen({ title: alert.title, indicator: alert.indicator!, ...(alert.campaign ? { extra: { campana: alert.campaign } } : {}) })}>Ver registros</button>}
                </li>))}</ul></Panel>}
              <div className="grid gap-4 xl:grid-cols-2">
                <Panel title="Embudo" subtitle="De los prospectos que entraron en el período, hasta dónde han llegado">
                  {totals.prospects === 0 ? <p className="py-4 text-sm text-text-2">Sin prospectos en el período.</p> : <ol className="space-y-3" data-trace-funnel>{data.funnel.map((step) => (
                    <li key={step.key}><button type="button" className="block min-h-11 w-full text-left" onClick={() => setOpen({ title: step.label, indicator: step.key, extra: { embudo: "1" } })}>
                      <span className="flex items-baseline justify-between gap-3 text-sm"><span className="font-semibold">{step.label}</span><span className="shrink-0 tabular-nums"><strong>{count(step.count)}</strong> <span className="text-text-2">{percent(step.count, totals.prospects)}</span></span></span>
                      <span className="mt-1 block h-2.5 overflow-hidden rounded-full bg-secondary"><span className="block h-full rounded-full bg-brand" style={{ width: `${(step.count / totals.prospects) * 100}%` }} /></span>
                      {step.medianDays !== null && <span className="mt-1 block text-[12.5px] text-text-2">{step.medianDays < 1 ? "El mismo día, por lo general" : `Tardan ${step.medianDays} días, por lo general`}</span>}
                    </button></li>))}</ol>}
                </Panel>
                <Panel title="Qué tan seguro es el origen" subtitle="De los prospectos del período. Lo que no se sabe se deja como desconocido.">
                  <ul className="space-y-3" data-trace-coverage>{(Object.keys(EVIDENCE_LABELS) as Evidence[]).map((key) => (
                    <li key={key}><span className="flex items-baseline justify-between gap-3 text-sm"><strong className="font-semibold">{EVIDENCE_LABELS[key]}</strong><span className="shrink-0 tabular-nums"><strong>{count(totals.coverage[key])}</strong> <span className="text-text-2">{percent(totals.coverage[key], totals.prospects)}</span></span></span><span className="block text-[13px] text-text-2">{EVIDENCE_NOTES[key]}</span></li>))}</ul>
                </Panel>
              </div>
            </>)}
            {active === "campanas" && (<>
              <Panel title="Por campaña" subtitle={value("modelo") === "cierre" ? "Contada con la última campaña antes de la venta" : "Contada con la campaña que trajo a cada contacto"}>
                <Rows rows={data.byCampaign} kind="campana" access={access} onOpen={setOpen} />
                {data.spendState ? <div className="mt-3 text-[13px] text-text-2"><DataFields layout="lines" items={[{ label: "Inversión de Meta Ads", value: data.spendState.meta === "real" ? "Leída" : SPEND.empty }, { label: "Inversión de Google Ads", value: data.spendState.google === "real" ? "Leída" : SPEND[data.spendState.google] }]} />{totals.spendCents === null && access.invest && used > 0 && <p className="mt-2">La inversión llega por campaña completa. Quita los otros filtros para verla.</p>}</div> : <p className="mt-3 text-[13px] text-text-2">La inversión es de todo el negocio y no se reparte por vendedor.</p>}
              </Panel>
              <Panel title="Por anuncio"><Rows rows={data.byAd} kind="anuncio" access={access} onOpen={setOpen} /></Panel>
              <Panel title="Por fuente"><Rows rows={data.bySource} kind="grupo_fuente" access={access} onOpen={setOpen} /></Panel>
            </>)}
            {active === "vendedores" && <Panel title="Por vendedor" subtitle="Las ventas se cuentan a quien atiende hoy al cliente"><Rows rows={data.byAdvisor} kind="grupo_asesor" access={access} onOpen={setOpen} /></Panel>}
            {active === "proyectos" && data.projects && <ProjectsTab projects={data.projects} byClient={data.profitByClient} byService={data.profitByService} />}
            {active !== "proyectos" && <Panel title="De dónde sale cada número"><details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Ver las reglas</summary><dl className="space-y-3 pt-2 text-sm">{GLOSSARY.map(([term, rule]) => <div key={term}><dt className="font-semibold">{term}</dt><dd className="text-text-2">{rule}</dd></div>)}</dl></details><p className="mt-1 text-[13px] text-text-2">{data.period.label}. Actualizado a las {new Date(data.updatedAt).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}.</p></Panel>}
          </div>
        )}
      </div>
      {open && recordQuery && <RecordsPanel title={open.title} query={recordQuery} onClose={() => setOpen(null)} />}
    </div>
  );
}
