"use client";

import Link from "next/link";
import { DataFields } from "@/components/ui/data-fields";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { request } from "@/components/notifications/api";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { reportBlocks, FREQUENCIES, PERIODS, rangeText, reportConfigSchema, showFigure, type Frequency, type Period, type Report, type ReportConfig } from "@/lib/reports";
import { ReportBlock, ReportParts } from "./report-parts";
import { cn } from "@/lib/utils";
import { Loading } from "@/components/ui/loading";

type Data = { report: Report; config: ReportConfig; accounts: { id: string; label: string }[] };
const fieldClass = "mt-1 h-11 w-full rounded-md border bg-background px-3 text-sm";

/** Cómo va el negocio en un periodo, de dónde vienen los clientes y el envío por correo. */
export function ReportClient({ initial }: { initial: Period }) {
  const [period, setPeriod] = useState<Period>(initial);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const turn = useRef(0);
  const load = useCallback(async () => {
    const mine = ++turn.current;
    const result = await request<Data>(`/api/reports?periodo=${period}`);
    if (mine !== turn.current) return;
    if (result.ok) { setData(result.data); setError(""); } else setError(result.message);
  }, [period]);
  useEffect(() => { void load(); }, [load]);
  const report = data?.report;
  const blocks = data ? reportBlocks(data.report, data.config.layout) : [];
  async function download() {
    setDownloading(true);
    const response = await fetch(`/api/reports/pdf?periodo=${period}`).catch(() => null);
    setDownloading(false);
    if (!response?.ok) return setError("No se pudo preparar el PDF. Inténtalo de nuevo.");
    const href = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = href;
    link.download = `Reporte-${data?.report.range.from ?? period}-${data?.report.range.to ?? ""}.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 300_000);
  }
  const money = (cents: number | null) => (cents === null ? "—" : showFigure(cents, true, report!.currency));
  const origins = report && (
    <>
      <ul className="divide-y rounded-lg border bg-card">{report.origins.slice(0, 10).map((item) => (
        <li key={item.name} data-origin={item.name} className="p-3 text-sm">
          <p className="flex justify-between gap-3 font-semibold"><span className="min-w-0 break-words">{item.name}</span><span className="shrink-0 tabular-nums">{money(item.incomeCents)}</span></p>
          <DataFields className="mt-1.5" columns={5} items={[
            { label: "Prospectos", value: item.prospects },
            { label: "Clientes que pagaron", value: item.clients },
            item.spendCents !== null && { label: "Invertiste", value: money(item.spendCents) },
            item.spendCents !== null && { label: "Costo por prospecto", value: money(item.costPerProspectCents) },
            item.spendCents !== null && item.returnPercent !== null && (item.returnPercent < 0
              ? { label: "Perdiste", value: `${-item.returnPercent}%`, tone: "text-danger-text" }
              : { label: "Ganaste", value: `${item.returnPercent}%`, tone: "text-success-text" }),
          ]} />
        </li>
      ))}</ul>
      <p className="text-xs text-text-2">El costo y la ganancia solo aparecen en las campañas con inversión registrada en Conexiones. «Ganaste» compara lo cobrado contra lo invertido en anuncios, sin otros gastos.</p>
    </>
  );
  return (
    <div className="flex h-full flex-col">
      <PageHeader module="Dashboard" title="Reporte" description="Cómo va el negocio, comparado con el periodo anterior."
        actions={<Button variant="outline" disabled={downloading} onClick={() => void download()}><Download aria-hidden /> {downloading ? "Preparando…" : "Descargar PDF"}</Button>} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"><div className="mx-auto max-w-4xl space-y-6">
        <Link href="/dashboard" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Volver al Dashboard</Link>
        <div role="group" data-swipe-tabs aria-label="Periodo" className="flex gap-2 overflow-x-auto">{(Object.keys(PERIODS) as Period[]).map((key) => (
          <button key={key} type="button" aria-pressed={period === key} onClick={() => setPeriod(key)} className={cn("min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold", period === key ? "border-foreground bg-foreground text-background" : "border-border-strong bg-card")}>{PERIODS[key]}</button>
        ))}</div>
        {error && <LoadError message={error} onRetry={() => void load()} />}
        {!data && !error && <Loading kind="list" rows={4} label="Cargando…" />}
        {data && report && <>
          <p className="text-sm text-text-2"><span className="inline-block first-letter:uppercase">{rangeText(report.range)}</span><span className="block">Antes: {rangeText(report.previous)}</span></p>
          {blocks.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-text-2">En este periodo no hay movimientos que mostrar.</p>}
          {blocks.map((block) => <div key={block.key} className="space-y-2"><ReportBlock block={block} currency={report.currency} />{block.key === "origenes" && origins}</div>)}
          <ReportParts config={data.config} onSaved={(config) => setData({ ...data, config })} />
          <Schedule config={data.config} accounts={data.accounts} period={period} onSaved={(config) => setData({ ...data, config })} />
        </>}
      </div></div>
    </div>
  );
}

function Schedule({ config, accounts, period, onSaved }: { config: ReportConfig; accounts: Data["accounts"]; period: Period; onSaved: (config: ReportConfig) => void }) {
  const [draft, setDraft] = useState(config);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const change = (next: Partial<ReportConfig>) => { setDraft((current) => ({ ...current, ...next })); setMessage(null); };
  // Lo escrito sin tocar «Agregar» también cuenta.
  const full = () => ({ ...draft, layout: config.layout, recipients: email.trim() ? [...draft.recipients, email.trim()] : draft.recipients });
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const parsed = reportConfigSchema.safeParse(full());
    if (!parsed.success) return setMessage({ ok: false, text: parsed.error.issues[0]?.message ?? "Revisa los datos." });
    setBusy(true);
    const result = await request<{ config: ReportConfig }>("/api/reports", "PUT", parsed.data);
    setBusy(false);
    if (result.ok) { setEmail(""); setMessage({ ok: true, text: "Guardado." }); setDraft(result.data.config); onSaved(result.data.config); } else setMessage({ ok: false, text: result.message });
  }
  async function sendNow() {
    setBusy(true);
    const result = await request<{ sent: number }>("/api/reports/send", "POST", { period });
    setBusy(false);
    setMessage(result.ok ? { ok: true, text: `Enviado a ${result.data.sent === 1 ? "1 correo" : `${result.data.sent} correos`}.` } : { ok: false, text: result.message });
  }
  return (
    <section aria-labelledby="envio" className="rounded-lg border bg-card p-4">
      <h2 id="envio" className="font-bold">Recibirlo por correo</h2>
      {accounts.length === 0 ? <p className="mt-1 text-sm text-text-2">Primero conecta una cuenta en <Link href="/settings/email" className="font-semibold underline underline-offset-4">Ajustes → Correo</Link>.</p> : (
        <form onSubmit={save} className="mt-3 space-y-3" data-report-schedule>
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5" checked={draft.active} onChange={(event) => change({ active: event.target.checked })} /> Enviarlo solo</label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-semibold">Cuándo<select className={fieldClass} value={draft.frequency} onChange={(event) => change({ frequency: event.target.value as Frequency })}>{Object.entries(FREQUENCIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="text-sm font-semibold">A partir de<select className={fieldClass} value={draft.hour} onChange={(event) => change({ hour: Number(event.target.value) })}>{Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{`${hour % 12 || 12}:00 ${hour < 12 ? "a.m." : "p.m."}`}</option>)}</select></label>
            <label className="text-sm font-semibold">Desde<select className={fieldClass} value={draft.accountId ?? ""} onChange={(event) => change({ accountId: event.target.value || null })}><option value="">Elige una cuenta</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          </div>
          <div>
            <label htmlFor="report-email" className="text-sm font-semibold">Quién lo recibe</label>
            <div className="mt-1 flex gap-2"><Input id="report-email" type="email" inputMode="email" className="h-11" placeholder="nombre@correo.com" value={email} onChange={(event) => setEmail(event.target.value)} /><Button type="button" variant="outline" className="min-h-11" disabled={!email.trim() || draft.recipients.length >= 10} onClick={() => { change({ recipients: [...draft.recipients, email.trim().toLowerCase()] }); setEmail(""); }}>Agregar</Button></div>
            <ul className="mt-2 flex flex-wrap gap-2">{draft.recipients.map((item) => <li key={item} className="flex items-center rounded-full border pl-3 text-sm"><span className="break-all">{item}</span><button type="button" aria-label={`Quitar ${item}`} className="flex h-11 w-11 items-center justify-center" onClick={() => change({ recipients: draft.recipients.filter((other) => other !== item) })}><X className="h-4 w-4" /></button></li>)}</ul>
          </div>
          {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-success-text" : "text-sm text-danger-text"}>{message.text}</p>}
          <div className="flex flex-wrap gap-2"><Button type="submit" className="min-h-11" disabled={busy}>Guardar</Button>{config.recipients.length > 0 && <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => void sendNow()}>Enviar este ahora</Button>}</div>
        </form>
      )}
    </section>
  );
}
