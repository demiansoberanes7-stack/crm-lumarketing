"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { ChartCard } from "./chart-card";

interface Errors { automations: number; webhooks: number; messages: number; total: number }
interface Health { errors24h: Errors }

export type ErrorDetailRow = {
  id: string;
  at: string;
  /** Quién o qué estaba en el otro extremo: contacto o recurso afectado. */
  subject: string;
  /** Segunda línea: canal/evento/regla de contexto. */
  context: string;
  error: string;
};

type ErrorKey = "messages" | "automations" | "webhooks";

/**
 * Errores de las últimas 24 h. Cada contador es expandible: al abrirlo pide
 * /api/dashboard/errors y muestra el detalle de los módulos operacionales.
 */
export function HealthSection({ health }: { health: Health }) {
  const errors = health.errors24h ?? { automations: 0, webhooks: 0, messages: 0, total: 0 };
  const [open, setOpen] = useState<ErrorKey | null>(null);
  const [details, setDetails] = useState<Partial<Record<ErrorKey, ErrorDetailRow[]>>>({});
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const errorRows: { key: ErrorKey; label: string; value: number }[] = [
    { key: "messages", label: "Mensajes fallidos", value: errors.messages },
    { key: "automations", label: "Automatizaciones", value: errors.automations },
    { key: "webhooks", label: "Webhooks", value: errors.webhooks },
  ];

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    const res = await fetch("/api/dashboard/errors", { cache: "no-store" }).catch(() => null);
    if (res?.ok) {
      const data = (await res.json().catch(() => null)) as Record<string, ErrorDetailRow[]> | null;
      if (data) {
        setDetails({
          messages: data.messages ?? [],
          automations: data.automations ?? [],
          webhooks: data.webhooks ?? [],
        });
      }
    } else {
      setFailed(true);
    }
    setLoading(false);
  }, []);

  function toggle(key: ErrorKey) {
    const next = open === key ? null : key;
    setOpen(next);
    if (next && Object.keys(details).length === 0) void load();
  }

  // Si el total cambia a 0 con el panel abierto, no hay nada que mostrar.
  useEffect(() => {
    if (errors.total === 0) setOpen(null);
  }, [errors.total]);

  const rows = open ? details[open] ?? [] : [];

  return (
    <ChartCard title="Errores — últimas 24 h">
      <div className={cn(
        "mb-3 rounded-xl border p-3",
        errors.total > 0
          ? "border-danger-soft bg-danger-tint"
          : "border-success-soft bg-success-tint"
      )}>
        <p className={cn("text-2xl font-bold tabular-nums", errors.total > 0 ? "text-danger-text" : "text-success-text")}>{errors.total}</p>
        <p className="text-xs text-text-3">eventos con error</p>
      </div>

      <ul className="space-y-1">
        {errorRows.map((r) => {
          const expanded = open === r.key;
          return (
            <li key={r.key}>
              <button
                type="button"
                onClick={() => toggle(r.key)}
                aria-expanded={expanded}
                className="flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex min-w-0 items-center gap-1.5 text-text-2">
                  <ChevronRight
                    className={cn(
                      "h-3.5 w-3.5 shrink-0 text-text-3 transition-transform",
                      expanded && "rotate-90"
                    )}
                    strokeWidth={2}
                  />
                  <span className="truncate">{r.label}</span>
                </span>
                <span className={cn(
                  "shrink-0 tabular-nums font-medium",
                  r.value > 0 ? "text-danger-text" : "text-text-3"
                )}>
                  {r.value}
                </span>
              </button>

              {expanded && (
                <div className="mb-2 ml-5 border-l-2 border-border pl-3">
                  {loading && rows.length === 0 && !failed ? (
                    <div role="status" aria-label="Cargando detalle de errores" className="ui-skeleton h-12" />
                  ) : failed ? (
                    <p role="alert" className="py-2 text-xs text-danger-text">
                      No se pudo cargar el detalle. Abre{" "}
                      <Link className="font-medium underline" href="/settings/diagnostics">Diagnóstico</Link>.
                    </p>
                  ) : rows.length === 0 ? (
                    <p className="py-2 text-xs text-text-3">
                      Sin eventos con error en las últimas 24 h.
                    </p>
                  ) : (
                    <ul className="space-y-2 py-1">
                      {rows.map((d) => (
                        <li key={d.id} className="min-w-0">
                          <p className="truncate text-xs font-semibold text-foreground" title={d.subject}>
                            {d.subject}
                          </p>
                          <p className="truncate font-mono text-[10.5px] tracking-[0.02em] text-text-3" title={d.context}>
                            {d.context} · {new Date(d.at).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                          </p>
                          <p className="break-words text-[11.5px] leading-snug text-danger-text">
                            {d.error}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <p className="mt-3 flex items-center gap-1.5 text-[11px] text-text-3">
        <RefreshCw className="h-3 w-3" aria-hidden="true" /> Ventana móvil de 24 h.{" "}
        <Link className="underline hover:text-foreground" href="/settings/diagnostics">
          Diagnóstico
        </Link>{" "}
        tiene el historial por canal.
      </p>
    </ChartCard>
  );
}
