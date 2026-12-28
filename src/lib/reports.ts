import { z } from "zod";
import { formatMoneyCents } from "@/lib/money";

export const FREQUENCIES = { diario: "Cada día", semanal: "Cada lunes", mensual: "El día 1 de cada mes" } as const;
export type Frequency = keyof typeof FREQUENCIES;
export const PERIODS = { ayer: "Ayer", semana: "Semana pasada", mes: "Mes pasado", actual: "Este mes" } as const;
export type Period = keyof typeof PERIODS;

/** Partes del reporte. Con ellas se arma igual en pantalla, en el PDF y en el correo. */
export const SECTIONS = {
  finanzas: "Dinero", ventas: "Prospectos y ventas", cotizaciones: "Cotizaciones", origenes: "De dónde llegaron", asesores: "Por asesor",
  catalogo: "Propiedades y catálogo web", bandeja: "Bandeja", insumos: "Elaboración",
} as const;
export type SectionKey = keyof typeof SECTIONS;
export const SECTION_KEYS = Object.keys(SECTIONS) as SectionKey[];
/** Cada métrica y la parte a la que pertenece. */
export const FIGURES = {
  income: ["finanzas", "Cobrado"], spent: ["finanzas", "Gastos"], net: ["finanzas", "Queda"],
  prospects: ["ventas", "Prospectos nuevos"], won: ["ventas", "Ventas ganadas"], lost: ["ventas", "Prospectos perdidos"], bookings: ["ventas", "Citas realizadas"],
  sent: ["cotizaciones", "Cotizaciones enviadas"], accepted: ["cotizaciones", "Cotizaciones aceptadas"], accepted_cents: ["cotizaciones", "Monto aceptado"],
  properties: ["catalogo", "Propiedades agregadas"], offers: ["catalogo", "Ofertas recibidas"], views: ["catalogo", "Vistas del catálogo web"], whatsapp: ["catalogo", "Toques a WhatsApp"],
  chats: ["bandeja", "Conversaciones nuevas"], messages_in: ["bandeja", "Mensajes recibidos"], messages_out: ["bandeja", "Mensajes enviados"],
  productions: ["insumos", "Elaboraciones"], pieces: ["insumos", "Piezas elaboradas"],
} as const satisfies Record<string, readonly [SectionKey, string]>;
export type FigureKey = keyof typeof FIGURES;
const MONEY: readonly string[] = ["income", "spent", "net", "accepted_cents"];
export const isMoney = (key: string) => MONEY.includes(key);

export type SectionChoice = { key: SectionKey; on: boolean; chart: boolean };
export type ReportLayout = { sections: SectionChoice[]; hidden: FigureKey[] };
const START: SectionKey[] = ["finanzas", "ventas", "cotizaciones", "origenes", "asesores"];
export const DEFAULT_LAYOUT: ReportLayout = { sections: SECTION_KEYS.map((key) => ({ key, on: START.includes(key), chart: true })), hidden: [] };
export const layoutSchema = z.object({
  sections: z.array(z.object({ key: z.enum(SECTION_KEYS as [SectionKey, ...SectionKey[]]), on: z.boolean(), chart: z.boolean() })).max(20),
  hidden: z.array(z.enum(Object.keys(FIGURES) as [FigureKey, ...FigureKey[]])).max(50),
}).transform((value): ReportLayout => {
  const known = value.sections.filter((item, index) => value.sections.findIndex((other) => other.key === item.key) === index);
  // Una parte nueva del CRM aparece al final y apagada.
  return { sections: [...known, ...SECTION_KEYS.filter((key) => !known.some((item) => item.key === key)).map((key) => ({ key, on: false, chart: true }))], hidden: [...new Set(value.hidden)] };
});

export const reportConfigSchema = z.object({
  layout: layoutSchema.default(DEFAULT_LAYOUT),
  active: z.boolean(),
  frequency: z.enum(Object.keys(FREQUENCIES) as [Frequency, ...Frequency[]]),
  hour: z.number().int().min(0).max(23),
  accountId: z.string().max(255).nullable(),
  recipients: z.array(z.string().trim().toLowerCase().pipe(z.email("Revisa que los correos estén bien escritos."))).max(10, "Máximo 10 correos.").transform((list) => [...new Set(list)]),
}).superRefine((value, context) => {
  if (!value.layout.sections.some((item) => item.on)) context.addIssue({ code: "custom", path: ["layout"], message: "Deja al menos una parte en el reporte." });
  if (!value.active) return;
  if (!value.accountId) context.addIssue({ code: "custom", path: ["accountId"], message: "Elige la cuenta desde la que se envía." });
  if (!value.recipients.length) context.addIssue({ code: "custom", path: ["recipients"], message: "Agrega al menos un correo." });
});
export type ReportConfig = z.infer<typeof reportConfigSchema>;
export const DEFAULT_REPORT: ReportConfig = { active: false, frequency: "semanal", hour: 8, accountId: null, recipients: [], layout: DEFAULT_LAYOUT };

export type Range = { from: string; to: string };
const DAY = 86_400_000;
const iso = (date: Date) => date.toISOString().slice(0, 10);
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const shift = (day: string, days: number) => iso(new Date(utc(day).getTime() + days * DAY));
const monthStart = (day: string, months = 0) => { const date = utc(day); return iso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1))); };

/** Día y hora del negocio. */
export function localNow(now: Date, timeZone: string): { day: string; hour: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now).map((part) => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** Ambos días incluidos. La semana va de lunes a domingo. */
export function periodRange(period: Period, today: string): Range {
  if (period === "ayer") return { from: shift(today, -1), to: shift(today, -1) };
  if (period === "actual") return { from: monthStart(today), to: today };
  if (period === "mes") return { from: monthStart(today, -1), to: shift(monthStart(today), -1) };
  const monday = shift(today, -((utc(today).getUTCDay() + 6) % 7));
  return { from: shift(monday, -7), to: shift(monday, -1) };
}
/** Contra qué se compara: el mismo tramo inmediatamente anterior; un mes, contra el mes anterior. */
export function previousRange(period: Period, range: Range): Range {
  if (period === "mes") return { from: monthStart(range.from, -1), to: shift(range.from, -1) };
  if (period === "actual") {
    const from = monthStart(range.from, -1);
    const to = shift(from, (utc(range.to).getTime() - utc(range.from).getTime()) / DAY);
    return { from, to: to < range.from ? to : shift(range.from, -1) };
  }
  const days = (utc(range.to).getTime() - utc(range.from).getTime()) / DAY + 1;
  return { from: shift(range.from, -days), to: shift(range.from, -1) };
}

const PERIOD_OF: Record<Frequency, Period> = { diario: "ayer", semanal: "semana", mensual: "mes" };
/**
 * Qué reporte toca ahora, o null. La clave dice de qué periodo es: si el
 * servidor estaba apagado a la hora, sale al volver ese mismo día, y nunca dos veces.
 */
export function reportDue(config: ReportConfig, now: Date, timeZone: string, lastKey: string | null): { key: string; period: Period } | null {
  if (!config.active) return null;
  const { day, hour } = localNow(now, timeZone);
  if (hour < config.hour) return null;
  if (config.frequency === "semanal" && utc(day).getUTCDay() !== 1) return null;
  if (config.frequency === "mensual" && !day.endsWith("-01")) return null;
  const key = `${config.frequency}:${day}`;
  return key === lastKey ? null : { key, period: PERIOD_OF[config.frequency] };
}

export type Figure = { key: string; label: string; value: number; before: number; money: boolean };
/** Lo que se dibuja día por día. */
export type DayRow = { day: string; income: number; spent: number; prospects: number; sent: number; views: number; messages_in: number; messages_out: number; pieces: number };
export type Origin = { name: string; prospects: number; clients: number; incomeCents: number; spendCents: number | null; costPerProspectCents: number | null; returnPercent: number | null };
export type Report = { period: Period; range: Range; previous: Range; currency: string; figures: Figure[]; origins: Origin[]; advisors: { name: string; prospects: number; won: number; incomeCents: number }[]; days: DayRow[] };

/** Sin inversión registrada no hay costo ni retorno que calcular: null, no cero. */
export function originMetrics(row: { prospects: number; incomeCents: number; spendCents: number | null }): Pick<Origin, "costPerProspectCents" | "returnPercent"> {
  const { prospects, incomeCents, spendCents } = row;
  if (!spendCents) return { costPerProspectCents: null, returnPercent: null };
  return { costPerProspectCents: prospects ? Math.round(spendCents / prospects) : null, returnPercent: Math.round(((incomeCents - spendCents) / spendCents) * 100) };
}

export const showFigure = (value: number, money: boolean, currency: string) => (money ? formatMoneyCents(value, currency) ?? "" : value.toLocaleString("en-US"));
/** Desde cero no hay porcentaje que dar. */
export function changeText(figure: Figure): string {
  if (figure.value === figure.before) return "igual que antes";
  if (figure.before === 0) return "antes no hubo";
  const percent = Math.round(((figure.value - figure.before) / Math.abs(figure.before)) * 100);
  return `${percent > 0 ? "+" : ""}${percent}%`;
}
const longDay = (day: string) => new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(utc(day));
export function rangeText({ from, to }: Range): string {
  if (from === to) return longDay(from);
  return `del ${from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(8)) : longDay(from)} al ${longDay(to)}`;
}

export type Series = { label: string; color: string; values: number[] };
export type Chart = { kind: "days"; title: string; days: string[]; series: Series[]; money: boolean } | { kind: "bars"; title: string; rows: { label: string; value: number }[]; money: boolean };
export type Block = { key: SectionKey; title: string; figures: Figure[]; table: { head: string[]; rows: string[][] } | null; chart: Chart | null };

const INK = { green: "#15803d", red: "#b91c1c", blue: "#1d4ed8", gray: "#6b7280" } as const;
const DAILY: Partial<Record<SectionKey, { title: string; money: boolean; series: [keyof Omit<DayRow, "day">, string, string][] }>> = {
  finanzas: { title: "Cobrado y gastos por día", money: true, series: [["income", "Cobrado", INK.green], ["spent", "Gastos", INK.red]] },
  ventas: { title: "Prospectos nuevos por día", money: false, series: [["prospects", "Prospectos", INK.blue]] },
  cotizaciones: { title: "Cotizaciones enviadas por día", money: false, series: [["sent", "Enviadas", INK.blue]] },
  catalogo: { title: "Vistas del catálogo web por día", money: false, series: [["views", "Vistas", INK.blue]] },
  bandeja: { title: "Mensajes por día", money: false, series: [["messages_in", "Recibidos", INK.blue], ["messages_out", "Enviados", INK.gray]] },
  insumos: { title: "Piezas elaboradas por día", money: false, series: [["pieces", "Piezas", INK.blue]] },
};
export const shortDay = (day: string) => new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", day: "numeric", month: "short" }).format(utc(day));
export const chartMax = (chart: Chart) => Math.max(0, ...(chart.kind === "days" ? chart.series.flatMap((item) => item.values) : chart.rows.map((row) => row.value)));

/** El reporte ya armado: qué partes, en qué orden y con qué gráfica. */
export function reportBlocks(report: Report, layout: ReportLayout): Block[] {
  const money = (cents: number | null) => (cents === null ? "—" : showFigure(cents, true, report.currency));
  return layout.sections.filter((item) => item.on).flatMap(({ key, chart: wanted }): Block[] => {
    const figures = report.figures.filter((item) => FIGURES[item.key as FigureKey]?.[0] === key && !layout.hidden.includes(item.key as FigureKey));
    let table: Block["table"] = null;
    let chart: Chart | null = null;
    const daily = DAILY[key];
    // Un solo día no hace gráfica.
    // Una métrica apagada tampoco se dibuja.
    const series = daily?.series.filter(([field]) => !layout.hidden.includes(field)) ?? [];
    if (daily && series.length > 0 && report.days.length > 1) chart = { kind: "days", title: series.length < daily.series.length ? `${series[0]![1]} por día` : daily.title, money: daily.money, days: report.days.map((row) => row.day), series: series.map(([field, label, color]) => ({ label, color, values: report.days.map((row) => row[field]) })) };
    if (key === "origenes" && report.origins.length > 0) {
      const top = report.origins.slice(0, 10);
      table = { head: ["Origen", "Prospectos", "Pagaron", "Cobrado"], rows: top.map((row) => [row.name, String(row.prospects), String(row.clients), money(row.incomeCents)]) };
      chart = { kind: "bars", title: "Prospectos por origen", money: false, rows: top.filter((row) => row.prospects > 0).sort((a, b) => b.prospects - a.prospects).map((row) => ({ label: row.name, value: row.prospects })) };
    }
    if (key === "asesores" && report.advisors.length > 0) {
      table = { head: ["Asesor", "Prospectos", "Ventas", "Cobrado"], rows: report.advisors.map((row) => [row.name, String(row.prospects), String(row.won), money(row.incomeCents)]) };
      chart = { kind: "bars", title: "Cobrado por asesor", money: true, rows: report.advisors.filter((row) => row.incomeCents > 0).map((row) => ({ label: row.name, value: row.incomeCents })) };
    }
    if (!wanted || (chart && chartMax(chart) === 0)) chart = null;
    return figures.length || table || chart ? [{ key, title: SECTIONS[key], figures, table, chart }] : [];
  });
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
/**
 * Las gráficas del correo son tablas con color: Gmail y Outlook quitan el SVG y
 * muchos bloquean las imágenes.
 */
function emailChart(chart: Chart, currency: string): string {
  const max = chartMax(chart);
  const show = (value: number) => escape(showFigure(value, chart.money, currency));
  const small = "font-size:12px;color:#6b7280";
  const title = `<p style="margin:12px 0 4px;font-size:13px;font-weight:bold">${escape(chart.title)}</p>`;
  if (chart.kind === "bars") {
    return `${title}<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse">${chart.rows.map((row) => `<tr><td style="width:38%;padding:3px 8px 3px 0;font-size:13px">${escape(row.label.slice(0, 60))}</td><td style="padding:3px 0"><table role="presentation" cellpadding="0" cellspacing="0" style="width:100%"><tr><td bgcolor="${INK.blue}" style="background:${INK.blue};height:14px;width:${Math.max(2, Math.round((row.value / max) * 70))}%;border-radius:3px;font-size:1px">&nbsp;</td><td style="padding-left:8px;font-size:13px;white-space:nowrap">${show(row.value)}</td></tr></table></td></tr>`).join("")}</table>`;
  }
  const bars = chart.days.map((_, index) => `<td valign="bottom" style="vertical-align:bottom;padding:0 1px">${chart.series.map((item) => { const height = Math.round((item.values[index]! / max) * 90); return height > 0 || item.values[index]! > 0 ? `<div style="height:${Math.max(2, height)}px;background:${item.color};font-size:1px;margin-top:1px">&nbsp;</div>` : ""; }).join("")}</td>`).join("");
  const legend = chart.series.map((item) => `<span style="color:${item.color}">&#9632;</span> ${escape(item.label)}`).join(" &nbsp; ");
  return `${title}<p style="margin:0 0 4px;${small}">${legend} &nbsp; Día más alto: ${show(max)}</p><table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed;border-bottom:1px solid #9ca3af"><tr style="height:92px">${bars}</tr></table><table role="presentation" style="width:100%"><tr><td style="${small}">${escape(shortDay(chart.days[0]!))}</td><td align="right" style="${small}">${escape(shortDay(chart.days.at(-1)!))}</td></tr></table>`;
}

export function reportEmail(report: Report, business: string, link: string, layout: ReportLayout = DEFAULT_LAYOUT): { subject: string; text: string; html: string } {
  const title = `Reporte de ${business.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()}, ${rangeText(report.range)}`;
  const blocks = reportBlocks(report, layout);
  const line = (item: Figure) => [item.label, showFigure(item.value, item.money, report.currency), changeText(item)] as const;
  const footer = "Recibes este correo porque administración te agregó en Dashboard → Reporte.";
  const cell = "padding:5px 12px 5px 0;border-bottom:1px solid #e5e7eb";
  const html = blocks.map((block) => `<h2 style="font-size:17px;margin:28px 0 6px">${escape(block.title)}</h2>${block.figures.length ? `<table style="width:100%;border-collapse:collapse;font-size:15px">${block.figures.map(line).map(([a, b, c]) => `<tr><td style="${cell}">${escape(a)}<br><span style="font-size:12px;color:#6b7280">${escape(c)}</span></td><td align="right" style="${cell};padding-right:0"><strong>${escape(b)}</strong></td></tr>`).join("")}</table>` : ""}${block.chart ? emailChart(block.chart, report.currency) : ""}${block.table ? `<table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:8px"><tr>${block.table.head.map((name, i) => `<th align="${i ? "right" : "left"}" style="${cell};font-size:12px;color:#6b7280">${escape(name)}</th>`).join("")}</tr>${block.table.rows.map((row) => `<tr>${row.map((value, i) => `<td align="${i ? "right" : "left"}" style="${cell}">${escape(value)}</td>`).join("")}</tr>`).join("")}</table>` : ""}`).join("");
  const text = blocks.map((block) => [block.title, ...block.figures.map(line).map(([a, b, c]) => `${a}: ${b} (${c})`), ...(block.table?.rows.map((row) => `${row[0]}: ${row.slice(1).map((value, i) => `${value} ${block.table!.head[i + 1]!.toLowerCase()}`).join(", ")}`) ?? [])].join("\n"));
  return {
    subject: title.slice(0, 200),
    text: [title, ...text, `Ver completo: ${link}`, footer].join("\n\n"),
    html: `<!doctype html><html lang="es"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111827"><div style="max-width:600px;margin:0 auto"><p style="font-size:18px"><strong>${escape(title)}</strong></p>${html}<p style="margin-top:28px">Ver completo: <a href="${escape(link)}">${escape(link)}</a></p><p style="font-size:13px;color:#4b5563">${footer}</p></div></body></html>`,
  };
}
