"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { request } from "@/components/notifications/api";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { DataFields } from "@/components/ui/data-fields";
import { FIGURES, SECTIONS, changeText, chartMax, shortDay, showFigure, type Block, type Chart, type FigureKey, type ReportConfig, type ReportLayout, type SectionChoice } from "@/lib/reports";

function ReportChart({ chart, currency }: { chart: Chart; currency: string }) {
  const max = chartMax(chart);
  const show = (value: number) => showFigure(value, chart.money, currency);
  return (
    <figure data-chart={chart.kind} className="rounded-lg border bg-card p-3">
      <figcaption className="flex flex-wrap justify-between gap-x-3 text-sm font-semibold">{chart.title}{chart.kind === "days" && <span className="text-xs font-normal text-text-2">Día más alto: {show(max)}</span>}</figcaption>
      {chart.kind === "bars" ? (
        <ul className="mt-3 space-y-2">{chart.rows.map((row) => (
          <li key={row.label} className="text-sm">
            <span className="flex justify-between gap-3"><span className="min-w-0 break-words">{row.label}</span><strong className="shrink-0 tabular-nums">{show(row.value)}</strong></span>
            <span aria-hidden className="mt-1 block h-2.5 rounded-full bg-[#1d4ed8]" style={{ width: `${Math.max(2, (row.value / max) * 100)}%` }} />
          </li>
        ))}</ul>
      ) : (
        <>
          <p className="mt-1 flex flex-wrap gap-3 text-xs text-text-2">{chart.series.map((item) => <span key={item.label} className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} />{item.label}</span>)}</p>
          <div className="mt-3 flex h-32 items-end gap-px border-b">{chart.days.map((day, index) => (
            <div key={day} className="flex h-full min-w-0 flex-1 items-end justify-center gap-px" title={`${shortDay(day)}: ${chart.series.map((item) => `${item.label} ${show(item.values[index]!)}`).join(", ")}`}>
              {chart.series.map((item) => <span key={item.label} className="max-w-5 flex-1 rounded-t-sm" style={{ background: item.color, height: item.values[index]! > 0 ? `${Math.max(2, (item.values[index]! / max) * 100)}%` : 0 }} />)}
            </div>
          ))}</div>
          <p className="mt-1 flex justify-between text-xs text-text-2"><span>{shortDay(chart.days[0]!)}</span><span>{shortDay(chart.days.at(-1)!)}</span></p>
        </>
      )}
    </figure>
  );
}

/** Una parte del reporte tal como sale en el PDF y en el correo. */
export function ReportBlock({ block, currency }: { block: Block; currency: string }) {
  return (
    <section data-block={block.key} aria-label={block.title} className="space-y-2">
      <h2 className="font-bold">{block.title}</h2>
      {block.figures.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">{block.figures.map((item) => (
          <div key={item.key} data-figure={item.key} className="min-w-0 rounded-lg border bg-card p-3">
            <dt className="text-xs text-text-2">{item.label}</dt>
            <dd className="break-words text-lg font-bold tabular-nums">{showFigure(item.value, item.money, currency)}</dd>
            <dd className="text-xs text-text-2">{changeText(item)}</dd>
          </div>
        ))}</dl>
      )}
      {block.chart && <ReportChart chart={block.chart} currency={currency} />}
      {block.key !== "origenes" && block.table && (
        <ul className="divide-y rounded-lg border bg-card">{block.table.rows.map((row, index) => (
          <li key={index} className="p-3 text-sm">
            <strong className="block break-words font-semibold">{row[0]}</strong>
            <DataFields className="mt-1.5" columns={3} items={row.slice(1).map((value, i) => ({ label: block.table!.head[i + 1]!, value }))} />
          </li>
        ))}</ul>
      )}
    </section>
  );
}

const NO_FIGURES = ["origenes", "asesores"];
/** Qué partes van, en qué orden, con qué métricas y con qué gráficas. */
export function ReportParts({ config, onSaved }: { config: ReportConfig; onSaved: (config: ReportConfig) => void }) {
  const [draft, setDraft] = useState<ReportLayout>(config.layout);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(config.layout);
  const change = (next: ReportLayout) => { setDraft(next); setMessage(null); };
  const set = (index: number, next: Partial<SectionChoice>) => change({ ...draft, sections: draft.sections.map((item, i) => (i === index ? { ...item, ...next } : item)) });
  const move = (index: number, step: 1 | -1) => {
    const sections = [...draft.sections];
    [sections[index], sections[index + step]] = [sections[index + step]!, sections[index]!];
    change({ ...draft, sections });
  };
  async function save() {
    if (!draft.sections.some((item) => item.on)) return setMessage({ ok: false, text: "Deja al menos una parte en el reporte." });
    setBusy(true);
    const result = await request<{ config: ReportConfig }>("/api/reports", "PUT", { ...config, layout: draft });
    setBusy(false);
    setMessage(result.ok ? { ok: true, text: "Guardado. Así saldrá en pantalla, en el PDF y en el correo." } : { ok: false, text: result.message });
    if (result.ok) onSaved(result.data.config);
  }
  return (
    <CollapsibleSection title="Qué lleva el reporte" defaultOpen={false}>
      <div data-report-parts className="space-y-3">
        <p className="text-sm text-text-2">Enciende las partes que quieras, elige sus métricas y su gráfica, y súbelas o bájalas para cambiar el orden.</p>
        <ol className="space-y-2">{draft.sections.map((item, index) => {
          const figures = (Object.keys(FIGURES) as FigureKey[]).filter((key) => FIGURES[key][0] === item.key);
          return (
            <li key={item.key} data-part={item.key} className="rounded-xl border bg-card p-3">
              <div className="flex items-center gap-1">
                <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={item.on} onChange={(event) => set(index, { on: event.target.checked })} />{SECTIONS[item.key]}</label>
                <Button type="button" variant="ghost" size="icon" className="h-11 w-11" disabled={index === 0} aria-label={`Subir ${SECTIONS[item.key]}`} onClick={() => move(index, -1)}><ArrowUp className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="icon" className="h-11 w-11" disabled={index === draft.sections.length - 1} aria-label={`Bajar ${SECTIONS[item.key]}`} onClick={() => move(index, 1)}><ArrowDown className="h-4 w-4" /></Button>
              </div>
              {item.on && (
                <div className="ml-1 mt-1 grid gap-x-4 border-t pt-1 sm:grid-cols-2">
                  {!NO_FIGURES.includes(item.key) && figures.map((key) => (
                    <label key={key} className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={!draft.hidden.includes(key)}
                      onChange={(event) => change({ ...draft, hidden: event.target.checked ? draft.hidden.filter((other) => other !== key) : [...draft.hidden, key] })} />{FIGURES[key][1]}</label>
                  ))}
                  <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={item.chart} onChange={(event) => set(index, { chart: event.target.checked })} />Gráfica</label>
                </div>
              )}
            </li>
          );
        })}</ol>
        {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-success-text" : "text-sm text-danger-text"}>{message.text}</p>}
        <Button type="button" className="min-h-11" disabled={busy || !dirty} onClick={() => void save()}>Guardar reporte</Button>
      </div>
    </CollapsibleSection>
  );
}
