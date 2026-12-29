"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { InspectorPanel } from "@/components/inspector-panel";
import { DataFields } from "@/components/ui/data-fields";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronDown, X } from "lucide-react";
import { EVIDENCE_LABELS, EVIDENCE_NOTES, type Evidence } from "@/lib/attribution";
import type { TraceRecord } from "@/lib/trace-report";
import { cn } from "@/lib/utils";

export const count = (value: number) => value.toLocaleString("en-US");
export const money = (cents: number | null | undefined, currency = "MXN") => (cents === null || cents === undefined ? "Sin datos" : `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency === "MXN" ? "" : ` ${currency}`}`);
export const day = (at: number | string) => new Date(at).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
export const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "Sin datos");

const EVIDENCE_TONE: Record<Evidence, string> = { confirmada: "bg-success-tint text-success-text", parcial: "bg-warning-tint text-warning-text", desconocida: "bg-subtle text-text-2" };
export const EvidenceBadge = ({ evidence }: { evidence: Evidence }) => <span title={EVIDENCE_NOTES[evidence]} className={cn("inline-block shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold", EVIDENCE_TONE[evidence])}>{EVIDENCE_LABELS[evidence]}</span>;

/** Encabezado de un apartado plegable; la flecha avisa que se puede abrir. */
export const Fold = ({ className, children }: { className?: string; children: ReactNode }) => (
  <summary className={cn("flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden", className)}>
    {children}<ChevronDown className="h-4 w-4 shrink-0 text-text-3 transition-transform [details[open]>summary>&]:rotate-180" aria-hidden />
  </summary>
);

/** Un número que se puede abrir para ver de qué registros sale. */
export function Figure({ label, value, hint, onOpen, wide }: { label: string; value: string; hint: ReactNode; onOpen?: () => void; wide?: boolean }) {
  const body = (
    <>
      <span className="block text-[13px] font-semibold leading-tight">{label}</span>
      <span className="mt-2 block break-words text-2xl font-bold leading-none tracking-[-0.02em] tabular-nums">{value}</span>
      <span className="mt-2 block text-[12.5px] leading-snug text-text-2">{hint}</span>
    </>
  );
  const box = cn("min-w-0 rounded-xl border border-border bg-card p-4 text-left shadow-xs", wide && "col-span-2 lg:col-span-1");
  return onOpen ? <button type="button" onClick={onOpen} aria-label={`${label}: ${value}. Ver los registros`} className={cn(box, "transition-colors hover:border-foreground")}>{body}</button> : <div className={box}>{body}</div>;
}

/** La lista detrás de un indicador, con enlace a cada ficha. */
export function RecordsPanel({ title, query, onClose }: { title: string; query: string; onClose: () => void }) {
  const [data, setData] = useState<{ total: number; records: TraceRecord[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setFailed(false);
    fetch(`/api/trazabilidad/registros?${query}`, { signal: controller.signal })
      .then(async (res) => { if (!res.ok) throw new Error("registros"); setData(await res.json()); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [query, retry]);
  return (
    <InspectorPanel open onClose={onClose} title={title} swipeToClose>
      <section className="flex min-h-0 flex-1 flex-col" aria-label={title} data-trace-records>
        <header className="form-dialog-header">
          <div className="min-w-0"><h2 className="form-dialog-title">{title}</h2>{data && <p className="text-sm text-text-2">{count(data.total)} {data.total === 1 ? "registro" : "registros"}{data.total > data.records.length ? `, se muestran los ${count(data.records.length)} más recientes` : ""}</p>}</div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded text-text-2 hover:bg-accent hover:text-foreground"><X className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {failed ? <p role="alert" className="text-sm">No se pudieron leer los registros. <button type="button" className="min-h-11 font-semibold underline" onClick={() => setRetry((n) => n + 1)}>Reintentar</button></p>
            : !data ? <Skeleton className="h-64" />
            : data.records.length === 0 ? <p className="py-6 text-sm text-text-2">Sin registros en el período.</p>
            : <ul className="divide-y rounded-lg border">{data.records.map((record) => (
              <li key={record.id} className="space-y-2 px-3 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {record.href ? <Link href={record.href} className="inline-flex min-h-8 items-center break-words text-sm font-semibold underline">{record.title}</Link> : <p className="break-words text-sm font-semibold">{record.title}</p>}
                    <p className="break-words text-[13px] text-text-2">{record.detail}</p>
                  </div>
                  <EvidenceBadge evidence={record.evidence} />
                </div>
                <DataFields columns={record.cents === null ? 2 : 3} items={[{ label: "Fecha", value: day(record.at) }, record.cents !== null && { label: "Monto", value: money(record.cents, record.currency) }, { label: "Campaña", value: record.campaign }]} />
              </li>
            ))}</ul>}
        </div>
      </section>
    </InspectorPanel>
  );
}
