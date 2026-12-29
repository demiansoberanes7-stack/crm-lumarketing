"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { count, day, EvidenceBadge, money } from "@/components/trace/trace-ui";
import type { JourneyResponse } from "@/lib/trace-journey";

const FIRST = 12;

/** En la ficha: de qué anuncio vino y todo lo que ha pasado, en orden. */
export function JourneyCard({ contactId }: { contactId: string }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<JourneyResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => { setData(null); setFailed(false); setAll(false); }, [contactId]);
  useEffect(() => {
    if (!open || data || failed) return;
    let alive = true;
    fetch(`/api/contacts/${contactId}/trayecto`).then(async (res) => { if (!res.ok) throw new Error("trayecto"); const body = await res.json(); if (alive) setData(body); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [open, data, failed, contactId]);
  return (
    <details className="form-dialog-section mt-4" data-contact-journey onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Origen y recorrido</summary>
      {failed ? <p role="alert" className="mt-2 text-sm">No se pudo leer el recorrido. <button type="button" className="min-h-11 font-semibold underline" onClick={() => setFailed(false)}>Reintentar</button></p> : !data ? <p className="mt-2 text-sm text-text-2">Cargando…</p> : (
        <div className="mt-2 space-y-4 text-sm">
          <DataFields columns={3} items={[{ label: "Contratado", value: money(data.totals.contractedCents) }, data.totals.collectedCents !== null && { label: "Cobrado", value: money(data.totals.collectedCents) }, { label: "Proyectos", value: count(data.totals.projects) }]} />
          {data.touches.length === 0 ? <p className="text-text-2">No llegó ningún dato de origen. No se supone ninguno.</p> : <ul className="space-y-3">{data.touches.map((touch) => (
            <li key={touch.label} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-start justify-between gap-2"><p className="font-semibold">{touch.label}</p><EvidenceBadge evidence={touch.evidence} /></div>
              <DataFields layout="lines" items={[{ label: "Fecha", value: day(touch.at) }, { label: "Campaña", value: touch.campaign }, touch.adSet && { label: "Conjunto", value: touch.adSet }, touch.ad && { label: "Anuncio", value: touch.ad }, touch.source && { label: "Fuente", value: touch.source }]} />
              {touch.ids.length > 0 && <details><summary className="flex min-h-11 cursor-pointer items-center text-[13px] font-semibold">Identificadores</summary><dl className="space-y-1 text-[13px]">{touch.ids.map((item) => <div key={item.label}><dt className="text-text-2">{item.label}</dt><dd className="break-all">{item.value}</dd></div>)}</dl></details>}
            </li>
          ))}</ul>}
          {data.same.length > 0 && <p>También es {data.same.map((item, index) => <span key={item.id}>{index > 0 && ", "}<Link href={`/contacts?contact=${item.id}`} className="font-semibold underline">{item.name}</Link></span>)}. Comparten recorrido.</p>}
          <ol className="divide-y rounded-lg border">{(all ? data.steps : data.steps.slice(0, FIRST)).map((step) => (
            <li key={`${step.kind}-${step.id}`} data-journey-step={step.kind} className="flex items-start justify-between gap-3 px-3 py-2">
              <span className="min-w-0"><span className="block text-[12.5px] text-text-2">{day(step.at)}</span>{step.href ? <Link href={step.href} className="break-words font-semibold underline">{step.title}</Link> : <span className="break-words font-semibold">{step.title}</span>}{step.detail && <span className="block break-words text-[13px] text-text-2">{step.detail}</span>}</span>
              {step.cents !== null && <span className="shrink-0 font-semibold tabular-nums">{money(step.cents, step.currency ?? "MXN")}</span>}
            </li>
          ))}</ol>
          {data.steps.length > FIRST && <button type="button" className="min-h-11 font-semibold underline" onClick={() => setAll(!all)}>{all ? "Ver menos" : `Ver los ${data.steps.length} momentos`}</button>}
        </div>
      )}
    </details>
  );
}
