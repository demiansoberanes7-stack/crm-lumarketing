"use client";

import Link from "next/link";
import { useState } from "react";
import { Panel } from "@/components/dashboard/overview-ui";
import { DataFields } from "@/components/ui/data-fields";
import { hoursLabel } from "@/lib/project-control";
import type { TraceProfitGroup, TraceProjectRow } from "@/lib/trace-report";
import { count, money } from "./trace-ui";

const margin = (value: number | null) => (value === null ? "Sin datos" : `${value}%`);
const tone = (cents: number | null) => (cents !== null && cents < 0 ? "text-danger-text" : undefined);

function Groups({ title, rows }: { title: string; rows: TraceProfitGroup[] }) {
  return (
    <Panel title={title} subtitle="Una cotización ligada a dos proyectos se suma una sola vez">
      <ul className="divide-y rounded-lg border">{rows.slice(0, 15).map((row) => (
        <li key={row.name} className="space-y-2 px-3 py-3">
          <p className="break-words text-sm font-semibold">{row.name}</p>
          <DataFields columns={4} items={[{ label: "Proyectos", value: count(row.projects) }, { label: "Contratado", value: money(row.contractedCents) }, { label: "Cobrado", value: money(row.collectedCents) }, { label: "Costo estimado", value: money(row.costCents) }, { label: "Ganancia estimada", value: money(row.profitCents), tone: tone(row.profitCents) }, { label: "Margen", value: margin(row.marginPercent) }]} />
        </li>
      ))}</ul>
    </Panel>
  );
}

/** Lo contratado, lo cobrado y lo que cuesta cada proyecto. */
export function ProjectsTab({ projects, byClient, byService }: { projects: TraceProjectRow[]; byClient: TraceProfitGroup[]; byService: TraceProfitGroup[] }) {
  const [all, setAll] = useState(false);
  if (projects.length === 0) return <Panel title="Proyectos"><p className="py-4 text-sm text-text-2">No hay proyectos activos con estos filtros.</p></Panel>;
  return (
    <div className="space-y-4" data-trace-projects>
      <Panel title="Rentabilidad por proyecto" subtitle="Desde que empezó cada proyecto, no solo en el período. Cotizar, cobrar y terminar son cosas distintas y aquí van por separado.">
        <ul className="divide-y rounded-lg border">{(all ? projects : projects.slice(0, 10)).map((row) => (
          <li key={row.id} className="space-y-3 px-3 py-3" data-trace-project={row.id}>
            <div className="min-w-0"><Link href={`/projects?projectId=${row.id}`} className="inline-flex min-h-8 items-center break-words text-sm font-semibold underline">{row.name}</Link><p className="text-[13px] text-text-2">{row.client}, {row.service}</p></div>
            <DataFields columns={4} items={[
              { label: "Contratado", value: money(row.contractedCents) }, { label: "Cobrado", value: money(row.collectedCents) }, { label: "Por cobrar", value: money(row.pendingCents) },
              { label: "Costo real", value: money(row.costCents) }, { label: "Costo estimado", value: money(row.estimatedCostCents) }, { label: "Presupuesto disponible", value: money(row.availableCents), tone: tone(row.availableCents) },
              { label: "Ganancia estimada", value: money(row.profitCents), tone: tone(row.profitCents) }, { label: "Margen", value: margin(row.marginPercent) }, { label: "Avance", value: `${row.progress}%` },
              { label: "Tareas", value: `${row.tasksDone} de ${row.tasks}` }, { label: "Horas reales", value: hoursLabel(row.minutes) }, { label: "Horas estimadas", value: row.budgetMinutes === null ? "Sin datos" : hoursLabel(row.budgetMinutes) },
            ]} />
            {row.sharedQuotes > 0 && <p className="text-[13px] text-warning-text">Comparte cotización con otro proyecto.</p>}
          </li>
        ))}</ul>
        {projects.length > 10 && <button type="button" className="min-h-11 text-sm font-semibold underline" onClick={() => setAll(!all)}>{all ? "Ver menos" : `Ver los ${projects.length}`}</button>}
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2"><Groups title="Por cliente" rows={byClient} /><Groups title="Por servicio" rows={byService} /></div>
    </div>
  );
}
