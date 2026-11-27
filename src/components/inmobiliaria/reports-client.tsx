"use client";

import React, { useEffect, useState } from "react";
import { ReportsView } from "./modules/ReportsView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider, useInmobiliaria } from "./inmobiliaria-context";

type ReporteApiResponse = {
  inventario: Array<{
    operation: string;
    status: string;
    count: number;
    totalCents: number;
  }>;
  cobranza: Array<{
    status: string;
    count: number;
    totalCents: number;
  }>;
  fichasPdf: {
    descargadas: number;
    enviadas: number;
  };
};

function formatCurrencyMXN(cents: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

function ReportsClientInner() {
  const { properties, leads, payments, advisors } = useInmobiliaria();
  const [reporte, setReporte] = useState<ReporteApiResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/reportes");
        if (res.ok && active) {
          const data = (await res.json()) as ReporteApiResponse;
          setReporte(data);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const totalPropsApi =
    reporte?.inventario.reduce((sum, item) => sum + item.count, 0) ?? 0;
  const totalPagadoCents =
    reporte?.cobranza.find((c) => c.status === "pagado")?.totalCents ?? 0;
  const totalPendienteCents =
    reporte?.cobranza.find((c) => c.status === "pendiente")?.totalCents ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <div className="mx-auto w-full max-w-[1440px] px-4 pt-4 sm:px-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Propiedades en BD
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums dark:text-white">
              {loading ? "…" : totalPropsApi}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Cobrado en rentas
            </p>
            <p className="mt-1 text-lg font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
              {loading ? "…" : formatCurrencyMXN(totalPagadoCents)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Por cobrar en rentas
            </p>
            <p className="mt-1 text-lg font-bold text-amber-600 tabular-nums dark:text-amber-400">
              {loading ? "…" : formatCurrencyMXN(totalPendienteCents)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Fichas PDF (desc. / env.)
            </p>
            <p className="mt-1 text-lg font-bold text-[#1E3A8A] tabular-nums dark:text-blue-400">
              {loading
                ? "…"
                : `${reporte?.fichasPdf.descargadas ?? 0} / ${reporte?.fichasPdf.enviadas ?? 0}`}
            </p>
          </div>
        </div>
      </div>
      <ReportsView
        properties={properties}
        leads={leads}
        payments={payments}
        advisors={advisors}
      />
    </div>
  );
}

export function ReportsClient() {
  return (
    <InmobiliariaProvider>
      <ReportsClientInner />
    </InmobiliariaProvider>
  );
}
