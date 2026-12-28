import { describe, expect, it } from "vitest";
import { changeText, DEFAULT_REPORT, localNow, originMetrics, periodRange, previousRange, reportConfigSchema, reportDue, reportEmail, DEFAULT_LAYOUT, SECTIONS, layoutSchema, reportBlocks, type Report } from "@/lib/reports";

const TZ = "America/Tijuana";
describe("reportes", () => {
  it("los periodos son completos y la semana empieza en lunes", () => {
    expect(periodRange("semana", "2026-12-26")).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(periodRange("semana", "2026-12-27")).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(periodRange("mes", "2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(periodRange("ayer", "2027-01-01")).toEqual({ from: "2026-12-31", to: "2026-12-31" });
  });
  it("compara contra el tramo anterior sin encimarse", () => {
    expect(previousRange("mes", periodRange("mes", "2026-04-10"))).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(previousRange("semana", { from: "2026-12-14", to: "2026-12-20" })).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(previousRange("actual", periodRange("actual", "2026-03-31"))).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  it("usa el día del negocio, no el de Londres", () => {
    expect(localNow(new Date("2026-12-28T05:00:00Z"), TZ)).toEqual({ day: "2026-12-27", hour: 21 });
  });
  it("sale una vez, a su hora y también si el servidor despertó tarde", () => {
    const config = { ...DEFAULT_REPORT, active: true, accountId: "x", recipients: ["a@e2e.test"] };
    expect(reportDue(config, new Date("2026-12-28T15:59:00Z"), TZ, null)).toBeNull();
    const due = reportDue(config, new Date("2026-12-28T16:00:00Z"), TZ, null);
    expect(due).toEqual({ key: "semanal:2026-12-28", period: "semana" });
    expect(reportDue(config, new Date("2026-12-28T23:00:00Z"), TZ, due!.key)).toBeNull();
    expect(reportDue(config, new Date("2026-12-28T23:00:00Z"), TZ, null)).not.toBeNull();
    expect(reportDue(config, new Date("2026-12-29T17:00:00Z"), TZ, null)).toBeNull();
    expect(reportDue({ ...config, active: false }, new Date("2026-12-28T17:00:00Z"), TZ, null)).toBeNull();
  });
  it("sin inversión no hay costo ni retorno, y desde cero no hay porcentaje", () => {
    expect(originMetrics({ prospects: 3, incomeCents: 100, spendCents: null })).toEqual({ costPerProspectCents: null, returnPercent: null });
    expect(originMetrics({ prospects: 0, incomeCents: 0, spendCents: 500 })).toEqual({ costPerProspectCents: null, returnPercent: -100 });
    expect(changeText({ key: "", label: "", value: 5, before: 0, money: false })).toBe("antes no hubo");
    expect(changeText({ key: "", label: "", value: -50, before: -100, money: true })).toBe("+50%");
  });
  it("el correo no deja pasar etiquetas ni saltos en el asunto", () => {
    const report: Report = { period: "mes", range: { from: "2026-11-01", to: "2026-11-30" }, previous: { from: "2026-10-01", to: "2026-10-31" }, currency: "MXN", advisors: [], days: [{ day: "2026-11-01", income: 100, spent: 0, prospects: 1, sent: 0, views: 0, messages_in: 0, messages_out: 0, pieces: 0 }, { day: "2026-11-02", income: 0, spent: 50, prospects: 0, sent: 0, views: 0, messages_in: 0, messages_out: 0, pieces: 0 }], figures: [{ key: "income", label: "Cobrado", value: 120000000, before: 0, money: true }], origins: [{ name: "<img src=x>", prospects: 1, clients: 0, incomeCents: 0, spendCents: null, costPerProspectCents: null, returnPercent: null }] };
    const mail = reportEmail(report, "Casa\r\nBcc: x@y.z", "https://crm.test/dashboard/reporte");
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.html).not.toContain("<img");
    expect(mail.text).toContain("1,200,000.00");
    expect(mail.html).toContain("Cobrado y gastos por día");
    // Solo lo elegido, en el orden elegido.
    const layout = layoutSchema.parse({ sections: [{ key: "origenes", on: true, chart: false }, { key: "finanzas", on: true, chart: false }], hidden: ["income"] });
    expect(layout.sections).toHaveLength(Object.keys(SECTIONS).length);
    expect(reportBlocks(report, layout).map((block) => block.key)).toEqual(["origenes"]);
    expect(reportBlocks(report, DEFAULT_LAYOUT).map((block) => block.key)).toEqual(["finanzas", "ventas", "origenes"]);
    expect(reportEmail(report, "Casa", "https://crm.test", layout).html).not.toContain("1,200,000.00");
  });
  it("encenderlo pide cuenta y destinatarios", () => {
    expect(reportConfigSchema.safeParse({ ...DEFAULT_REPORT, active: true }).success).toBe(false);
    expect(reportConfigSchema.safeParse(DEFAULT_REPORT).success).toBe(true);
  });
});
