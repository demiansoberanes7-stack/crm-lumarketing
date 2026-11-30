"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { DashboardClient } from "./dashboard-client";

const AnalyticsClient = dynamic(
  () => import("@/components/analytics/analytics-client").then((mod) => mod.AnalyticsClient),
  { ssr: false }
);

type DashboardTab = "resumen" | "reportes";

export function DashboardHome({ userName }: { userName: string }) {
  const [tab, setTab] = useState<DashboardTab>("resumen");

  return (
    <div data-dashboard-home className="flex h-full min-h-0 flex-col">
      <nav role="tablist" aria-label="Secciones del Dashboard" data-dashboard-tabs className="shrink-0">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "resumen"}
          data-dashboard-tab="resumen"
          onClick={() => setTab("resumen")}
        >
          Resumen
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "reportes"}
          data-dashboard-tab="reportes"
          onClick={() => setTab("reportes")}
        >
          Reportes
        </button>
      </nav>
      <section role="tabpanel" data-dashboard-panel={tab} className="min-h-0 flex-1 overflow-hidden">
        {tab === "resumen" ? <DashboardClient userName={userName} /> : <AnalyticsClient />}
      </section>
    </div>
  );
}
