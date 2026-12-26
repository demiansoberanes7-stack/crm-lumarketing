import { z } from "zod";
import { formatMoneyCents } from "@/lib/money";

export const FREQUENCIES = { diario: "Cada día", semanal: "Cada lunes", mensual: "El día 1 de cada mes" } as const;
export type Frequency = keyof typeof FREQUENCIES;
export const PERIODS = { ayer: "Ayer", semana: "Semana pasada", mes: "Mes pasado", actual: "Este mes" } as const;
export type Period = keyof typeof PERIODS;

export const reportConfigSchema = z.object({
  active: z.boolean(),
  frequency: z.enum(Object.keys(FREQUENCIES) as [Frequency, ...Frequency[]]),
  hour: z.number().int().min(0).max(23),
  accountId: z.string().max(255).nullable(),
  recipients: z.array(z.string().trim().toLowerCase().pipe(z.email("Revisa que los correos estén bien escritos."))).max(10, "Máximo 10 correos.").transform((list) => [...new Set(list)]),
}).superRefine((value, context) => {
  if (!value.active) return;
  if (!value.accountId) context.addIssue({ code: "custom", path: ["accountId"], message: "Elige la cuenta desde la que se envía." });
  if (!value.recipients.length) context.addIssue({ code: "custom", path: ["recipients"], message: "Agrega al menos un correo." });
});
export type ReportConfig = z.infer<typeof reportConfigSchema>;
export const DEFAULT_REPORT: ReportConfig = { active: false, frequency: "semanal", hour: 8, accountId: null, recipients: [] };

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
export type Origin = { name: string; prospects: number; clients: number; incomeCents: number; spendCents: number | null; costPerProspectCents: number | null; returnPercent: number | null };
export type Report = { period: Period; range: Range; previous: Range; currency: string; figures: Figure[]; origins: Origin[]; advisors: { name: string; prospects: number; won: number; incomeCents: number }[] };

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

/** Filas para Excel: una tabla larga, fácil de filtrar. */
export function reportRows(report: Report): Record<string, string | number>[] {
  const row = (section: string, name: string, figure: string, value: number | null, before: number | "" = "") => ({ Sección: section, Nombre: name, Dato: figure, Valor: value ?? "", Anterior: before });
  const pesos = (cents: number | null) => (cents === null ? null : cents / 100);
  return [
    ...report.figures.map((item) => row("Resumen", "", item.label, item.money ? item.value / 100 : item.value, item.money ? item.before / 100 : item.before)),
    ...report.origins.flatMap((item) => [
      row("Origen", item.name, "Prospectos", item.prospects), row("Origen", item.name, "Clientes que pagaron", item.clients), row("Origen", item.name, "Cobrado", pesos(item.incomeCents)),
      row("Origen", item.name, "Inversión", pesos(item.spendCents)), row("Origen", item.name, "Costo por prospecto", pesos(item.costPerProspectCents)), row("Origen", item.name, "Retorno %", item.returnPercent),
    ]),
    ...report.advisors.flatMap((item) => [row("Asesor", item.name, "Prospectos", item.prospects), row("Asesor", item.name, "Ganados", item.won), row("Asesor", item.name, "Cobrado", pesos(item.incomeCents))]),
  ];
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
export function reportEmail(report: Report, business: string, link: string): { subject: string; text: string; html: string } {
  const title = `Reporte de ${business.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()}, ${rangeText(report.range)}`;
  const lines = report.figures.map((item) => [item.label, showFigure(item.value, item.money, report.currency), changeText(item)] as const);
  const origins = report.origins.slice(0, 8).map((item) => [item.name, `${item.prospects} prospectos`, showFigure(item.incomeCents, true, report.currency)] as const);
  const table = (rows: readonly (readonly [string, string, string])[]) => `<table style="border-collapse:collapse;font-size:15px">${rows.map(([a, b, c]) => `<tr><td style="padding:4px 16px 4px 0">${escape(a)}</td><td style="padding:4px 16px 4px 0;text-align:right"><strong>${escape(b)}</strong></td><td style="padding:4px 0;color:#4b5563">${escape(c)}</td></tr>`).join("")}</table>`;
  const plain = (rows: readonly (readonly [string, string, string])[]) => rows.map(([a, b, c]) => `${a}: ${b} (${c})`).join("\n");
  const footer = "Recibes este correo porque administración te agregó en Dashboard → Reporte.";
  return {
    subject: title.slice(0, 200),
    text: [title, plain(lines), origins.length ? `De dónde llegaron:\n${plain(origins)}` : "", `Ver completo: ${link}`, footer].filter(Boolean).join("\n\n"),
    html: `<!doctype html><html lang="es"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111827"><p><strong>${escape(title)}</strong></p>${table(lines)}${origins.length ? `<p><strong>De dónde llegaron</strong></p>${table(origins)}` : ""}<p>Ver completo: <a href="${escape(link)}">${escape(link)}</a></p><p style="font-size:13px;color:#4b5563">${footer}</p></body></html>`,
  };
}
