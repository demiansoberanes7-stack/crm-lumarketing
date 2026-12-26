"use client";

import { useEffect, useState } from "react";
import { BANDS, FACTOR_KEYS, HEALTH_FACTORS, type Band, type HealthFactor } from "@/lib/client-health";
import { cn } from "@/lib/utils";

export type Health = { id: string; name: string; score: number | null; band: Band | null; factors: Record<HealthFactor, number | null>; advice: string | null; quietDays: number | null; before: number | null; recovered: boolean };
const TONE: Record<Band, string> = { saludable: "bg-success-tint text-success-text", estable: "bg-info-tint text-info-text", observacion: "bg-warning-tint text-warning-text", riesgo: "bg-danger-tint text-danger-text" };
export const BandBadge = ({ band }: { band: Band | null }) => <span className={cn("inline-block rounded-md px-2 py-0.5 text-xs font-semibold", band ? TONE[band] : "bg-subtle text-text-2")}>{band ? BANDS[band] : "Faltan datos"}</span>;

/** Por qué tiene esa calificación: cada parte por separado, y lo que no se sabe dicho como tal. */
export function HealthBreakdown({ health }: { health: Health }) {
  const [history, setHistory] = useState<{ day: string; score: number }[]>([]);
  useEffect(() => {
    let alive = true;
    void fetch(`/api/health-score/${health.id}`).then((r) => (r.ok ? r.json() : null)).then((d: { history?: { day: string; score: number }[] } | null) => { if (alive) setHistory(d?.history ?? []); }).catch(() => undefined);
    return () => { alive = false; };
  }, [health.id]);
  const recent = history.slice(-60);
  return (
    <div className="space-y-3 text-sm">
      {health.advice && <p className="font-semibold">{health.advice}</p>}
      <dl className="space-y-2">{FACTOR_KEYS.map((key) => {
        const value = health.factors[key];
        return (
          <div key={key}>
            <div className="flex justify-between gap-2"><dt>{HEALTH_FACTORS[key].label}</dt><dd className="shrink-0 font-semibold tabular-nums">{value === null ? <span className="font-normal text-text-2">Sin datos</span> : value}</dd></div>
            {value !== null && <div className="mt-1 h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-foreground" style={{ width: `${value}%` }} /></div>}
            <p className="mt-0.5 text-xs text-text-2">{HEALTH_FACTORS[key].how}</p>
          </div>
        );
      })}</dl>
      {recent.length > 1 && (
        <figure>
          <div className="flex h-16 items-end gap-px" role="img" aria-label={`Calificación del ${recent[0]!.day} al ${recent.at(-1)!.day}: de ${recent[0]!.score} a ${recent.at(-1)!.score}`}>{recent.map((item) => <span key={item.day} className="flex-1 rounded-t-sm bg-text-3" style={{ height: `${Math.max(4, item.score)}%` }} />)}</div>
          <figcaption className="mt-1 flex justify-between text-xs text-text-2"><span>{recent[0]!.day}: {recent[0]!.score}</span><span>hoy: {recent.at(-1)!.score}</span></figcaption>
        </figure>
      )}
    </div>
  );
}

/** En la ficha del cliente. No se dibuja si la función está apagada. */
export function HealthCard({ contactId }: { contactId: string }) {
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    let alive = true;
    setHealth(null);
    void fetch(`/api/health-score/${contactId}`).then((r) => (r.ok ? r.json() : null)).then((d: { health?: Health } | null) => { if (alive) setHealth(d?.health ?? null); }).catch(() => undefined);
    return () => { alive = false; };
  }, [contactId]);
  if (!health) return null;
  return (
    <details className="form-dialog-section mt-4" data-contact-health>
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-semibold"><span>Salud del cliente{health.score !== null && <strong className="ml-2 text-lg tabular-nums">{health.score}</strong>}</span><BandBadge band={health.band} /></summary>
      <div className="mt-2">{health.score === null && <p className="mb-3 text-sm text-text-2">Todavía no hay suficiente historia para calificarlo.</p>}<HealthBreakdown health={health} /></div>
    </details>
  );
}
