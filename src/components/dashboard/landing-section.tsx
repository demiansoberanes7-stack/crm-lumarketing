"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { useEffect, useState } from "react";
import { MessageCircle, MousePointerClick, Timer, Users } from "lucide-react";
import { GroupedBars, MountainChart } from "@/components/dashboard/lazy-charts";
import { Metric, Panel } from "@/components/dashboard/overview-ui";
import { readingTime, type LandingMetrics } from "@/lib/landing-metrics";

const number = (value: number) => value.toLocaleString("es-MX");
const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "UTC" });

/** Qué pasa con los enlaces del catálogo web: visitas, propiedades abiertas, lectura y mensajes. */
export function LandingSection({ period, advisor, wholeTeam }: { period: string; advisor: string; wholeTeam: boolean }) {
  const [data, setData] = useState<LandingMetrics | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/dashboard/catalogo?${new URLSearchParams({ period, ...(advisor ? { asesor: advisor } : {}) })}`, { signal: controller.signal })
      .then(async (res) => { if (!res.ok) throw new Error("landing"); setData((await res.json()) as LandingMetrics); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [period, advisor, retry]);

  if (failed) return <Panel title="Catálogo web"><p role="alert" className="text-sm">No se pudieron leer las visitas. <button type="button" className="min-h-11 font-semibold underline" onClick={() => setRetry((n) => n + 1)}>Reintentar</button></p></Panel>;
  if (!data) return <Panel title="Catálogo web"><Skeleton className="h-72" /></Panel>;
  const { totals } = data;
  return (
    <div data-landing-metrics>
      <Panel title="Catálogo web" subtitle={wholeTeam ? "Todas las visitas a los enlaces que comparte tu equipo" : "Solo visitas que llegaron por el enlace de esta persona"}>
        {totals.visits === 0 && totals.whatsapp === 0 ? (
          <p className="py-6 text-sm text-text-2">{data.enabled ? "Sin visitas en el período. Comparte tu enlace desde Propiedades → Compartir inventario." : "La página está apagada. Se activa en Propiedades → Compartir inventario."}</p>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric icon={<Users className="h-4 w-4" />} label="Visitas" value={number(totals.visits)} hint={`${number(totals.visitors)} ${totals.visitors === 1 ? "persona" : "personas"}, contadas una vez al día`} />
              <Metric icon={<MousePointerClick className="h-4 w-4" />} label="Propiedades abiertas" value={number(totals.opened)} hint="Veces que alguien entró a una ficha" />
              <Metric icon={<MessageCircle className="h-4 w-4" />} label="Clics en WhatsApp" value={number(totals.whatsapp)} hint={totals.rate === null ? "Desde el listado" : `${Math.round(totals.rate)} por cada 100 fichas abiertas`} />
              <Metric icon={<Timer className="h-4 w-4" />} label="Lectura promedio" value={readingTime(totals.averageSeconds)} hint="Por cada ficha abierta" />
            </div>
            {data.byDay.length > 1 && <MountainChart data={data.byDay.map((row) => ({ ...row, fecha: dayLabel(row.day) }))} xKey="fecha" series={[{ key: "visits", label: "Visitas" }, { key: "opened", label: "Fichas abiertas" }, { key: "whatsapp", label: "Clics en WhatsApp" }]} />}
            {data.products.length > 0 && (
              <section aria-label="Propiedades más vistas">
                <h4 className="mb-2 text-sm font-bold">Propiedades más vistas</h4>
                <ul className="divide-y rounded-lg border">{data.products.map((item) => (
                  <li key={item.id} className="px-3 py-2.5 text-sm">
                    <p className="break-words font-semibold">{item.name}</p>
                    <p className="tabular-nums text-text-2">{number(item.views)} {item.views === 1 ? "vista" : "vistas"} · {readingTime(item.averageSeconds)} de lectura · {number(item.whatsapp)} {item.whatsapp === 1 ? "clic" : "clics"} en WhatsApp</p>
                  </li>
                ))}</ul>
              </section>
            )}
            {data.advisors.length > 1 && (
              <section aria-label="Por asesor">
                <h4 className="mb-2 text-sm font-bold">Por asesor</h4>
                <GroupedBars data={data.advisors} nameKey="name" series={[{ key: "visits", label: "Visitas" }, { key: "opened", label: "Fichas abiertas" }, { key: "whatsapp", label: "Clics en WhatsApp" }]} />
              </section>
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}
