"use client";

import { useEffect, useState } from "react";
import { CalendarCheck, Handshake, MessagesSquare, Star, UserCheck, Users } from "lucide-react";
import { Metric, Panel } from "@/components/dashboard/overview-ui";
import { DataFields } from "@/components/ui/data-fields";
import { share, type AcquisitionResponse, type AcquisitionRow } from "@/lib/acquisition-report";

const VIEWS = [
  { value: "byChannel", label: "Canal" },
  { value: "byCampaign", label: "Campaña" },
  { value: "byAdvisor", label: "Asesor" },
] as const;
type View = (typeof VIEWS)[number]["value"];

const SPEND_NOTE: Record<AcquisitionResponse["spend"], string> = {
  real: "La inversión es la que reporta Meta Ads. El costo aparece cuando la campaña se llama igual en Meta y en el CRM.",
  empty: "Meta Ads está conectado, pero no reportó inversión en el período.",
  disconnected: "Sin costo por prospecto: falta conectar Meta Ads en Ajustes, Conexiones.",
  error: "La última lectura de Meta Ads falló. La inversión puede estar atrasada.",
  hidden: "La inversión es de todo el negocio y no se reparte por asesor.",
};

const number = (value: number) => value.toLocaleString("es-MX");
const money = (cents: number, currency: string) => new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(cents / 100);
const selectClass = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-background pl-3 pr-9 text-sm font-medium";

function Rows({ rows, view }: { rows: AcquisitionRow[]; view: View }) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return <p className="py-6 text-sm text-text-2">{view === "byCampaign" ? "Ningún prospecto del período llegó de una campaña registrada." : "Sin prospectos en el período."}</p>;
  return (
    <>
      <ul className="divide-y rounded-lg border">
        {(all ? rows : rows.slice(0, 8)).map((row, index) => (
          <li key={`${row.name}-${index}`} className="space-y-2 px-3 py-3">
            <p className="break-words text-sm font-semibold">{row.name}</p>
            <DataFields columns={4} items={[
              { label: "Prospectos", value: number(row.prospects) },
              { label: "Calificados", value: number(row.qualified) },
              view !== "byAdvisor" && { label: "Con asesor", value: number(row.assigned) },
              { label: "Con seguimiento", value: number(row.followed) },
              { label: "Con cita", value: number(row.appointments) },
              { label: "Cierres", value: number(row.won) },
              { label: "Conversión", value: share(row.won, row.prospects) ?? "Sin datos" },
              view === "byCampaign" && { label: "Inversión", value: row.spendCents === null || !row.currency ? "Sin datos" : money(row.spendCents, row.currency) },
              view === "byCampaign" && { label: "Costo por prospecto", value: row.costCents === null || !row.currency ? "Sin datos" : money(row.costCents, row.currency) },
            ]} />
          </li>
        ))}
      </ul>
      {rows.length > 8 && <button type="button" className="min-h-11 text-sm font-semibold underline" onClick={() => setAll(!all)}>{all ? "Ver menos" : `Ver los ${rows.length}`}</button>}
    </>
  );
}

/** De dónde llegan los prospectos y en qué terminan, por canal, campaña y asesor. */
export function AcquisitionSection({ period, advisor, wholeTeam }: { period: string; advisor: string; wholeTeam: boolean }) {
  const [data, setData] = useState<AcquisitionResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [channel, setChannel] = useState("");
  const [campaign, setCampaign] = useState("");
  const [property, setProperty] = useState("");
  const [segment, setSegment] = useState("");
  const [view, setView] = useState<View>("byChannel");
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ period, ...(advisor ? { asesor: advisor } : {}), ...(channel ? { canal: channel } : {}), ...(campaign ? { campana: campaign } : {}), ...(property ? { inmueble: property } : {}), ...(segment ? { segmento: segment } : {}) });
    fetch(`/api/dashboard/captacion?${query}`, { signal: controller.signal })
      .then(async (res) => { if (!res.ok) throw new Error("captacion"); setData((await res.json()) as AcquisitionResponse); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [period, advisor, channel, campaign, property, segment, retry]);

  if (failed) return <Panel title="Captación de prospectos"><p role="alert" className="text-sm">No se pudo leer la captación. <button type="button" className="min-h-11 font-semibold underline" onClick={() => setRetry((n) => n + 1)}>Reintentar</button></p></Panel>;
  if (!data) return <Panel title="Captación de prospectos"><p className="text-sm text-text-2">Cargando…</p></Panel>;
  const { totals } = data;
  const of = (part: number) => share(part, totals.prospects);
  const views = VIEWS.filter((item) => wholeTeam || item.value !== "byAdvisor");
  const current = views.some((item) => item.value === view) ? view : "byChannel";
  // Lo elegido sigue en la lista aunque el período nuevo ya no lo traiga.
  const options = (values: string[], chosen: string) => (chosen && !values.includes(chosen) ? [chosen, ...values] : values).map((name) => ({ id: name, name }));
  const filters = [
    { label: "Filtrar por canal", all: "Todos los canales", value: channel, set: setChannel, options: options(data.channels, channel) },
    { label: "Filtrar por campaña", all: "Todas las campañas", value: campaign, set: setCampaign, options: options(data.campaigns, campaign) },
    { label: "Filtrar por inmueble", all: "Todos los inmuebles", value: property, set: setProperty, options: options(data.properties, property) },
    { label: "Filtrar por segmento", all: "Todos los segmentos", value: segment, set: setSegment, options: data.segments },
  ];
  const partial = Boolean(channel || property || segment);
  return (
    <div data-acquisition>
      <Panel title="Captación de prospectos" subtitle="Quienes entraron en el período y hasta dónde han llegado">
        {data.posts && (
          <div data-acquisition-posts className="mb-4 space-y-2 rounded-lg border p-3">
            <p className="text-sm font-semibold">Publicaciones</p>
            <DataFields columns={4} items={[
              { label: "Salieron en Facebook", value: number(data.posts.facebook) },
              { label: "Salieron en Instagram", value: number(data.posts.instagram) },
              { label: "Programadas hoy", value: number(data.posts.scheduled) },
              { label: "Con error", value: number(data.posts.failed) },
            ]} />
          </div>
        )}
        {data.channels.length === 0 && !partial && !campaign ? (
          <p className="py-6 text-sm text-text-2">Sin prospectos nuevos en el período.</p>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {filters.map((item) => item.options.length > 0 && (
                <select key={item.label} aria-label={item.label} value={item.value} onChange={(event) => item.set(event.target.value)} className={selectClass}>
                  <option value="">{item.all}</option>
                  {item.options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              <Metric icon={<Users className="h-4 w-4" />} label="Prospectos" value={number(totals.prospects)} hint="Entraron en el período" />
              <Metric icon={<UserCheck className="h-4 w-4" />} label="Con asesor" value={number(totals.assigned)} hint={of(totals.assigned) ?? "Sin datos"} />
              <Metric icon={<MessagesSquare className="h-4 w-4" />} label="Con seguimiento" value={number(totals.followed)} hint={of(totals.followed) ?? "Sin datos"} />
              <Metric icon={<Star className="h-4 w-4" />} label="Calificados" value={number(totals.qualified)} hint={of(totals.qualified) ?? "Sin datos"} />
              <Metric icon={<CalendarCheck className="h-4 w-4" />} label="Con cita" value={number(totals.appointments)} hint={of(totals.appointments) ?? "Sin datos"} />
              <Metric icon={<Handshake className="h-4 w-4" />} label="Cierres" value={number(totals.won)} hint={of(totals.won) ?? "Sin datos"} />
            </div>
            <div role="group" aria-label="Ver captación por" className="flex items-center gap-0.5 rounded-lg border border-border bg-subtle p-0.5 sm:w-fit">
              {views.map((item) => (
                <button key={item.value} type="button" onClick={() => setView(item.value)} aria-pressed={current === item.value} className={`min-h-11 flex-1 rounded-md px-4 text-sm font-medium transition-colors ${current === item.value ? "bg-background text-foreground shadow-xs" : "text-text-2 hover:text-foreground"}`}>{item.label}</button>
              ))}
            </div>
            <Rows key={current} rows={data[current]} view={current} />
            {current === "byCampaign" && <p className="text-[13px] text-text-2">{partial && data.spend === "real" ? "Deja solo el filtro de campaña para ver la inversión: Meta la reporta por campaña completa." : SPEND_NOTE[data.spend]}</p>}
          </div>
        )}
      </Panel>
    </div>
  );
}
