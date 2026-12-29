"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Panel } from "@/components/dashboard/overview-ui";
import { Button } from "@/components/ui/button";
import { showProblem } from "@/components/ui/confirm";
import { DataFields } from "@/components/ui/data-fields";
import { Skeleton } from "@/components/ui/skeleton";
import { SIGNAL_LABELS, type QualityCheck, type QualityPair, type QualityResponse, type SyncLine } from "@/lib/trace-quality";
import { cn } from "@/lib/utils";
import { count } from "./trace-ui";

const SYNC: Record<SyncLine["status"], { label: string; tone: string }> = {
  ok: { label: "Al día", tone: "bg-success-tint text-success-text" },
  error: { label: "Con error", tone: "bg-danger-tint text-danger-text" },
  atrasada: { label: "Atrasada", tone: "bg-warning-tint text-warning-text" },
  sin_conectar: { label: "Sin lecturas", tone: "bg-subtle text-text-2" },
};
const TONE: Record<QualityCheck["severity"], string> = { danger: "bg-danger-tint text-danger-text", warning: "bg-warning-tint text-warning-text", info: "bg-info-tint text-info-text" };
const moment = (iso: string) => new Date(iso).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function Pair({ pair, onDecide }: { pair: QualityPair; onDecide: (decision: "misma_persona" | "distintas") => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const decide = async (decision: "misma_persona" | "distintas") => { setBusy(true); await onDecide(decision); setBusy(false); };
  return (
    <li className="space-y-3 px-3 py-3" data-quality-pair>
      <DataFields columns={2} items={[pair.a, pair.b].map((item) => ({ label: item.phone ?? item.channel, value: <Link href={`/contacts?contact=${item.id}`} className="break-words underline">{item.name}</Link> }))} />
      <p className="text-[13px] text-text-2">{pair.signals.map((signal) => SIGNAL_LABELS[signal] ?? signal).join(" y ")}. Confianza {pair.confidence}.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11 max-sm:flex-1" disabled={busy} onClick={() => void decide("misma_persona")}>Es la misma persona</Button>
        <Button type="button" variant="outline" className="min-h-11 max-sm:flex-1" disabled={busy} onClick={() => void decide("distintas")}>Son distintas</Button>
      </div>
    </li>
  );
}

/** Qué datos faltan, se repiten o están atrasados, y con qué regla se decide. */
export function QualityTab() {
  const [data, setData] = useState<QualityResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch("/api/trazabilidad/calidad");
      if (!res.ok) throw new Error("calidad");
      setData(await res.json());
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (failed && !data) return <Panel title="Calidad de los datos"><p role="alert" className="text-sm">No se pudo revisar la información. <button type="button" className="min-h-11 font-semibold underline" onClick={() => void load()}>Reintentar</button></p></Panel>;
  if (!data) return <Skeleton className="h-96 rounded-xl" />;
  const pending = data.checks.filter((check) => check.count > 0);
  const fine = data.checks.filter((check) => check.count === 0);
  const decide = async (pair: QualityPair, decision: "misma_persona" | "distintas") => {
    const res = await fetch("/api/trazabilidad/calidad", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ contactos: [pair.a.id, pair.b.id], decision }) }).catch(() => null);
    if (!res?.ok) { await showProblem("No se guardó la decisión. Inténtalo de nuevo."); return; }
    setData((current) => current && { ...current, pairs: current.pairs.filter((item) => item !== pair) });
  };
  return (
    <div className="space-y-4" data-trace-quality>
      <Panel title="Fichas que podrían ser la misma persona" subtitle="Nada se mezcla ni se borra: al confirmarlo, las dos comparten su recorrido de campañas. Un nombre parecido no cuenta como señal.">
        {data.pairs.length === 0 ? <p className="py-4 text-sm text-text-2">No hay parejas por revisar.</p>
          : <ul className="divide-y rounded-lg border">{data.pairs.map((pair) => <Pair key={`${pair.a.id}-${pair.b.id}`} pair={pair} onDecide={(decision) => decide(pair, decision)} />)}</ul>}
      </Panel>
      <Panel title="Datos por completar" subtitle={`Revisado el ${moment(data.checkedAt)}, con todo lo registrado y no solo el período`}>
        {pending.length === 0 ? <p className="py-4 text-sm text-text-2">Todas las revisiones salieron bien.</p> : (
          <ul className="divide-y rounded-lg border">{pending.map((check) => (
            <li key={check.id} data-quality-check={check.id}>
              <details>
                <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 text-sm font-semibold">{check.title}</span>
                  <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums", TONE[check.severity])}>{count(check.count)} de {count(check.total)}</span>
                </summary>
                <div className="space-y-3 px-3 pb-3">
                  <p className="text-[13px] text-text-2">{check.rule}</p>
                  <p className="text-[13px] text-text-2">Fuente: {check.source}.</p>
                  <ul className="divide-y rounded-lg border">{check.records.map((record) => (
                    <li key={record.id} className="px-3 py-2 text-sm">{record.href ? <Link href={record.href} className="break-words font-semibold underline">{record.title}</Link> : <span className="break-words font-semibold">{record.title}</span>}<span className="block break-words text-[13px] text-text-2">{record.detail}</span></li>
                  ))}</ul>
                  {check.count > check.records.length && <p className="text-[13px] text-text-2">Se muestran los {check.records.length} más recientes.</p>}
                </div>
              </details>
            </li>
          ))}</ul>
        )}
        {fine.length > 0 && <details className="mt-3"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{count(fine.length)} {fine.length === 1 ? "revisión sin problemas" : "revisiones sin problemas"}</summary><ul className="space-y-2 pt-1 text-[13px]">{fine.map((check) => <li key={check.id} data-quality-fine={check.id}><strong className="font-semibold">{check.title}.</strong> <span className="text-text-2">{check.rule}</span></li>)}</ul></details>}
      </Panel>
      <Panel title="Lecturas de cada plataforma" subtitle="Cuándo llegó por última vez un dato de fuera">
        <ul className="divide-y rounded-lg border">{data.syncs.map((sync) => (
          <li key={sync.id} data-sync={sync.id} data-sync-status={sync.status} className="space-y-2 px-3 py-3">
            <div className="flex items-start justify-between gap-3"><p className="text-sm font-semibold">{sync.name}</p><span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold", SYNC[sync.status].tone)}>{SYNC[sync.status].label}</span></div>
            {sync.status !== "sin_conectar" && <DataFields columns={2} items={[{ label: "Última lectura correcta", value: sync.lastAt ? moment(sync.lastAt) : "Ninguna todavía" }, { label: "Registros", value: sync.records === null ? "Sin datos" : count(sync.records) }]} />}
            {sync.error && <p className="break-words text-[13px] text-danger-text">{sync.error}</p>}
          </li>
        ))}</ul>
      </Panel>
    </div>
  );
}
