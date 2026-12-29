"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BANDS, FACTOR_KEYS, HEALTH_FACTORS, healthConfigSchema, type Band, type HealthConfig } from "@/lib/client-health";
import { BandBadge, HealthBreakdown, type Health } from "./health-factors";
import { Loading } from "@/components/ui/loading";

const GROUPS: [Band | "sin", string][] = [["riesgo", BANDS.riesgo], ["observacion", BANDS.observacion], ["estable", BANDS.estable], ["saludable", BANDS.saludable], ["sin", "Faltan datos"]];

/** Clientes por qué tanto necesitan atención: los que están en riesgo, primero. */
export function HealthClient({ admin }: { admin: boolean }) {
  const [data, setData] = useState<{ config: HealthConfig; clients: Health[] } | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const load = useCallback(async () => {
    const response = await fetch("/api/health-score", { cache: "no-store" }).catch(() => null);
    if (!response?.ok) { setError("No se pudo cargar la salud de los clientes."); return; }
    setData(await response.json()); setError("");
  }, []);
  useEffect(() => { void load(); }, [load]);
  const recovered = data?.clients.filter((item) => item.recovered).length ?? 0;
  return (
    <div className="flex h-full flex-col">
      <PageHeader module="Clientes" title="Salud de clientes" description="Quién necesita atención, según lo que está registrado en el CRM."
        actions={admin ? <Button size="sm" variant="outline" aria-expanded={editing} onClick={() => setEditing(!editing)}>Cómo se califica</Button> : undefined} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"><div className="mx-auto max-w-3xl space-y-5">
        <Link href="/contacts" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Volver a Clientes</Link>
        {error && <LoadError message={error} onRetry={() => void load()} />}
        {!data && !error && <Loading kind="list" rows={4} label="Cargando…" />}
        {data && editing && <ConfigForm config={data.config} onSaved={() => { setEditing(false); void load(); }} />}
        {data?.clients.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-text-2">Aquí verás a tus clientes con su calificación. Aún no hay ninguno.</p>}
        {recovered > 0 && <p className="text-sm font-semibold text-success-text">{recovered === 1 ? "Un cliente se recuperó" : `${recovered} clientes se recuperaron`} en los últimos 90 días.</p>}
        {data && GROUPS.map(([band, label]) => {
          const list = data.clients.filter((item) => (item.band ?? "sin") === band);
          if (!list.length) return null;
          return (
            <section key={band} aria-label={label}>
              <h2 className="mb-2 font-bold">{label} <span className="font-normal text-text-2">{list.length}</span></h2>
              <ul className="divide-y rounded-lg border bg-card">{list.map((item) => (
                <li key={item.id}><details className="group" data-health-client={item.name}>
                  <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-3 py-2 [&::-webkit-details-marker]:hidden">
                    <span className="w-9 shrink-0 text-right text-lg font-bold tabular-nums">{item.score ?? "—"}</span>
                    <span className="min-w-0 flex-1 text-sm"><strong className="block break-words font-semibold">{item.name}</strong><span className="text-xs text-text-2">{item.advice ?? (item.score === null ? "Falta historia para calificarlo" : "Va bien")}{item.before !== null && item.score !== null && item.before !== item.score && ` · ${item.score > item.before ? "subió" : "bajó"} ${Math.abs(item.score - item.before)} en 30 días`}</span></span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-text-3 transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <Lazy><div className="space-y-3 px-3 pb-4"><BandBadge band={item.band} /><HealthBreakdown health={item} /><Link href={`/contacts?contact=${item.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Abrir ficha</Link></div></Lazy>
                </details></li>
              ))}</ul>
            </section>
          );
        })}
      </div></div>
    </div>
  );
}

/** El detalle pide su historial: solo se monta al abrirlo. */
function Lazy({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return <div ref={(node) => {
    const parent = node?.closest("details");
    if (!parent || open) return;
    parent.addEventListener("toggle", () => setOpen(true), { once: true });
  }}>{open && children}</div>;
}

function ConfigForm({ config, onSaved }: { config: HealthConfig; onSaved: () => void }) {
  const [draft, setDraft] = useState(config);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const total = FACTOR_KEYS.reduce((sum, key) => sum + draft.weights[key], 0);
  const number = (value: string) => Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const parsed = healthConfigSchema.safeParse(draft);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Revisa los números.");
    setBusy(true);
    const response = await fetch("/api/health-score", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(parsed.data) }).catch(() => null);
    setBusy(false);
    if (response?.ok) onSaved(); else setError("No se guardó. Intenta de nuevo.");
  }
  return (
    <form onSubmit={save} className="space-y-4 rounded-lg border bg-card p-4" data-health-config>
      <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="mb-2 font-bold">Cuánto pesa cada parte <span className={total === 100 ? "font-normal text-text-2" : "text-danger-text"}>suma {total} de 100</span></legend>
        {FACTOR_KEYS.map((key) => <label key={key} className="text-sm font-semibold">{HEALTH_FACTORS[key].label}<Input type="number" inputMode="numeric" min={0} max={100} className="mt-1 h-11" value={draft.weights[key]} onChange={(event) => setDraft({ ...draft, weights: { ...draft.weights, [key]: number(event.target.value) } })} /></label>)}
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-2 font-bold">Desde cuántos puntos</legend>
        {([["healthy", BANDS.saludable], ["stable", BANDS.estable], ["watch", BANDS.observacion]] as const).map(([key, label]) => <label key={key} className="text-sm font-semibold">{label}<Input type="number" inputMode="numeric" min={0} max={100} className="mt-1 h-11" value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: number(event.target.value) })} /></label>)}
      </fieldset>
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      <Button type="submit" className="min-h-11" disabled={busy || total !== 100}>Guardar calificación</Button>
    </form>
  );
}
