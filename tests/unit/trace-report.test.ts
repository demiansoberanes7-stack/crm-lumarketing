import { describe, expect, it } from "vitest";
import { attributionOf, evidenceOf } from "@/lib/attribution";
import { joinPeople, buildTrace, campaignFinder, NO_CAMPAIGN, NO_CLIENT, profitBy, projectRows, traceAlerts, traceRecords, type TraceFacts, type TracePerson, type TraceProject, type TraceTouch } from "@/lib/trace-report";
import { phoneKey, syncLine } from "@/lib/trace-quality";

const DAY = 86_400_000;
const at = (day: number) => Date.UTC(2026, 0, day, 18);
const range = { from: Date.UTC(2026, 0, 1), to: Date.UTC(2026, 1, 1) - 1 };
const all = { money: true, invest: true };

const touch = (id: string, day: number, extra: Partial<TraceTouch> = {}): TraceTouch => ({
  id, at: at(day), platform: null, source: null, clickType: null, campaignExternalId: null, campaignId: null, campaignName: null, utmCampaign: null, adExternalId: null, adName: null, adSetName: null, clickId: null, ...extra,
});
const meta = (id: string, day: number, campaign: string, ad = "a1") => touch(id, day, { platform: "meta_ads", campaignExternalId: campaign, adExternalId: ad });
const person = (id: string, touches: TraceTouch[], extra: Partial<TracePerson> = {}): TracePerson => ({
  id, name: `Persona ${id}`, archived: false, createdAt: at(2), advisorId: "u1", advisor: "Ana", source: "Facebook", touches, conversationAt: null, opportunityAt: at(2), qualifiedAt: null, closedAt: null, products: [], ...extra,
});
const facts = (extra: Partial<TraceFacts> = {}): TraceFacts => ({ people: [], quotes: [], closings: [], payments: [], spend: [], campaigns: [{ id: "c1", platform: "meta_ads", externalId: "100", name: "Preventa Norte" }], projects: [], ...extra });
const quote = (id: string, contactId: string | null, acceptedDay: number | null, cents = 1_000_000, currency = "MXN") => ({ id, number: id, contactId, status: acceptedDay === null ? "sent" : "accepted", cents, currency, createdAt: at(5), acceptedAt: acceptedDay === null ? null : at(acceptedDay) });

describe("fichas confirmadas como la misma persona", () => {
  it("cuentan una vez, con las ventas y los toques de todas, sin perder a las demás", () => {
    const joined = joinPeople(facts({ people: [person("b", [], { createdAt: at(3), qualifiedAt: at(6), source: null }), person("a", [], { createdAt: at(1), source: "Google" }), person("c", [], { createdAt: at(4), qualifiedAt: at(5) }), person("z", [])], quotes: [quote("q1", "c", 7)] }), [["a", "b"], ["b", "c"], ["a", "fuera"]]);
    expect(joined.people.map((row) => row.id).sort()).toEqual(["a", "z"]);
    expect(joined.people.find((row) => row.id === "a")).toMatchObject({ createdAt: at(1), qualifiedAt: at(5), source: "Google" });
    expect(joined.quotes[0]!.contactId).toBe("a");
  });
});

describe("cobros y negociaciones en otra moneda", () => {
  const paid = (id: string, cents: number, currency: string) => ({ id, contactId: "p1", at: at(12), cents, currency, label: "Pago" });
  const mixed = facts({ people: [person("p1", [meta("t1", 1, "100")])], payments: [paid("y1", 300_000, "MXN"), paid("y2", 50_000, "USD")], closings: [paid("e1", 70_000, "USD")] });
  it("no se suman a los pesos y se avisa cuántos son", () => {
    const report = buildTrace(mixed, range, {}, all);
    expect(report.totals).toMatchObject({ collectedCents: 300_000, contractedCents: 0, sales: 1, foreign: 1, foreignPayments: 1 });
    expect(report.byCampaign[0]!.collectedCents).toBe(300_000);
  });
  it("el detalle los enseña con su moneda", () => {
    expect(traceRecords(mixed, range, {}, "cobros").map((row) => [row.id, row.currency]).sort()).toEqual([["y1", "MXN"], ["y2", "USD"]]);
    expect(traceRecords(mixed, range, {}, "ventas")[0]).toMatchObject({ cents: 70_000, currency: "USD" });
  });
});

describe("evidencia y reglas de atribución", () => {
  const dated = (item: TraceTouch) => ({ ...item, occurredAt: new Date(item.at) });
  it("solo el número de la campaña la confirma", () => {
    expect(evidenceOf(meta("t", 1, "100"))).toBe("confirmada");
    expect(evidenceOf(touch("t", 1, { utmCampaign: "norte" }))).toBe("parcial");
    expect(evidenceOf(touch("t", 1, { source: "whatsapp" }))).toBe("desconocida");
  });
  it("separa el primer contacto, la campaña que lo trajo y la del cierre", () => {
    const list = [touch("directo", 1), meta("norte", 2, "100"), meta("sur", 8, "200"), touch("vuelve", 9), meta("tarde", 20, "300")].map(dated);
    const result = attributionOf(list, new Date(at(10)));
    expect([result.first?.id, result.acquisition?.id, result.closing?.id, result.last?.id]).toEqual(["directo", "norte", "sur", "vuelve"]);
  });
  it("sin toques no inventa nada", () => expect(attributionOf([])).toEqual({ first: null, last: null, acquisition: null, closing: null }));
});

describe("a qué campaña pertenece un toque", () => {
  const find = campaignFinder([{ id: "c1", platform: "meta_ads", externalId: "100", name: "Preventa Norte" }, { id: "c2", platform: "manual", externalId: null, name: "Feria" }], []);
  it("usa el nombre guardado de la campaña conocida", () => expect(find(meta("t", 1, "100"))).toMatchObject({ key: "meta_ads:100", name: "Preventa Norte" }));
  it("une por nombre exacto o por el número escrito en utm_campaign, y sigue siendo parcial", () => {
    expect(find(touch("t", 1, { utmCampaign: "preventa  norte" }))).toMatchObject({ key: "meta_ads:100", evidence: "parcial" });
    expect(find(touch("t", 1, { utmCampaign: "100" }))).toMatchObject({ key: "meta_ads:100", evidence: "parcial" });
  });
  it("con dos campañas del mismo nombre no adivina", () => {
    const two = campaignFinder([{ id: "a", platform: "meta_ads", externalId: "1", name: "Norte" }, { id: "b", platform: "google_ads", externalId: "2", name: "Norte" }], []);
    expect(two(touch("t", 1, { utmCampaign: "Norte" })).key).toBe("nombre:norte");
  });
  it("un anuncio o un clic sin campaña lo dice", () => {
    expect(find(touch("t", 1, { platform: "meta_ads", adExternalId: "9" })).name).toContain("campaña por identificar");
    expect(find(touch("t", 1, { clickId: "x", clickType: "gclid" }))).toMatchObject({ key: "clic:Google Ads", evidence: "parcial" });
    expect(find(touch("t", 1)).key).toBe(NO_CAMPAIGN);
  });
});

describe("del anuncio al ingreso", () => {
  const base = facts({
    people: [person("p1", [meta("t1", 2, "100")], { qualifiedAt: at(4), conversationAt: at(2) }), person("p2", [meta("t2", 3, "100")]), person("p3", [], { source: null })],
    quotes: [quote("Q1", "p1", 10)],
    payments: [{ id: "y1", contactId: "p1", at: at(12), cents: 300_000, currency: "MXN", label: "Anticipo" }],
    spend: [{ platform: "meta_ads", externalId: "100", name: "Preventa Norte", currency: "MXN", cents: 100_000, clicks: 40 }],
  });
  const report = buildTrace(base, range, {}, all);
  it("sigue la campaña hasta el dinero, sin confundir contratado con cobrado", () => {
    expect(report.byCampaign[0]).toMatchObject({ key: "meta_ads:100", prospects: 2, qualified: 1, quoted: 1, customers: 1, sales: 1, contractedCents: 1_000_000, collectedCents: 300_000, spendCents: 100_000, costPerLeadCents: 50_000, costPerCustomerCents: 100_000, roas: 3 });
    expect(report.totals).toMatchObject({ prospects: 3, sales: 1, contractedCents: 1_000_000, collectedCents: 300_000, spendCents: 100_000, roas: 3, coverage: { confirmada: 2, parcial: 0, desconocida: 1 } });
  });
  it("el detalle tiene los mismos registros que el número", () => {
    expect(traceRecords(base, range, {}, "prospectos")).toHaveLength(report.totals.prospects);
    expect(traceRecords(base, range, { campaign: "meta_ads:100" }, "ventas")).toMatchObject([{ id: "Q1", campaign: "Preventa Norte", cents: 1_000_000 }]);
    expect(traceRecords(base, range, {}, "cobros").reduce((sum, row) => sum + (row.cents ?? 0), 0)).toBe(report.totals.collectedCents);
    for (const step of report.funnel) expect(traceRecords(base, range, {}, step.key, { cohort: true })).toHaveLength(step.count);
  });
  it("sin permiso no hay cobros ni inversión", () => {
    const limited = buildTrace(base, range, {}, { money: false, invest: false });
    expect(limited.totals).toMatchObject({ collectedCents: null, spendCents: null, roas: null });
    expect(limited.byCampaign.every((row) => row.spendCents === null && row.collectedCents === null)).toBe(true);
    expect(limited.funnel.some((step) => step.key === "cobros")).toBe(false);
  });
  it("con un filtro que no es campaña no reparte la inversión", () => {
    expect(buildTrace(base, range, { source: "Facebook" }, all).totals.spendCents).toBeNull();
    expect(buildTrace(base, range, { campaign: "meta_ads:100" }, all).totals.spendCents).toBe(100_000);
  });
  it("una venta de otra moneda se dice aparte y no se suma", () => {
    const usd = buildTrace({ ...base, quotes: [quote("Q1", "p1", 10), quote("Q2", "p2", 11, 500, "USD")] }, range, {}, all);
    expect(usd.totals).toMatchObject({ contractedCents: 1_000_000, sales: 2, foreign: 1 });
  });
  it("dos monedas en la inversión no dan un total", () => {
    const mixed = buildTrace({ ...base, spend: [...base.spend, { platform: "google_ads", externalId: "7", name: "Buscador", currency: "USD", cents: 5, clicks: 1 }] }, range, {}, all);
    expect(mixed.totals.spendCents).toBeNull();
  });
  it("sin inversión no hay costo ni retorno, tampoco cero", () => {
    expect(buildTrace({ ...base, spend: [] }, range, {}, all).totals).toMatchObject({ spendCents: null, costPerLeadCents: null, roas: null });
  });
  it("un cobro se queda con la campaña de la venta que paga, no con un anuncio posterior", () => {
    const later = { ...base, people: [person("p1", [meta("t1", 2, "100"), meta("t9", 11, "900")])] };
    expect(buildTrace(later, range, { model: "cierre" }, all).byCampaign.find((row) => row.collectedCents)?.key).toBe("meta_ads:100");
  });
  it("la marca de cierre cuenta como venta sin monto solo si no hay otra", () => {
    const closed = buildTrace({ ...base, people: [person("p1", [], { closedAt: at(10) }), person("p2", [], { closedAt: at(11) })] }, range, {}, all);
    expect(closed.totals).toMatchObject({ sales: 2, salesWithoutAmount: 1, contractedCents: 1_000_000 });
  });
  it("la venta y el cobro sin cliente cuentan en el total y se señalan", () => {
    const orphan = buildTrace({ ...base, quotes: [quote("Q9", null, 9)], payments: [{ id: "y9", contactId: null, at: at(9), cents: 100, currency: "MXN", label: "Pago" }] }, range, {}, all);
    expect(orphan.totals).toMatchObject({ orphanSales: 1, orphanCollectedCents: 100, sales: 1 });
    expect(orphan.bySource.find((row) => row.key === NO_CLIENT)?.sales).toBe(1);
  });
  it("un archivado no es prospecto, pero su venta no desaparece", () => {
    const gone = buildTrace({ ...base, people: [person("p1", [meta("t1", 2, "100")], { archived: true })] }, range, {}, all);
    expect(gone.totals).toMatchObject({ prospects: 0, sales: 1 });
  });
});

describe("rentabilidad", () => {
  const project = (id: string, extra: Partial<TraceProject> = {}): TraceProject => ({ id, name: id, contactId: "p1", client: "Persona", service: "Diseño", status: "activo", progress: 50, advisor: null, startAt: null, endAt: null, tasks: 2, tasksDone: 1, quotes: [{ id: "Q1", cents: 1_000_000 }], payments: [{ id: "y1", cents: 400_000 }], expenseCents: 200_000, minutes: 120, budgetCents: 250_000, budgetMinutes: 240, hourlyCostCents: 50_000, ...extra });
  it("costo real, estimado y por cobrar", () => {
    expect(projectRows([project("A")])[0]).toMatchObject({ contractedCents: 1_000_000, collectedCents: 400_000, pendingCents: 600_000, laborCents: 100_000, costCents: 300_000, estimatedCostCents: 400_000, availableCents: -50_000, profitCents: 600_000, marginPercent: 60 });
  });
  it("una cotización y un cobro compartidos se suman una vez", () => {
    expect(profitBy([project("A"), project("B")], () => "Persona")[0]).toMatchObject({ projects: 2, contractedCents: 1_000_000, collectedCents: 400_000, costCents: 800_000, profitCents: 200_000 });
  });
  it("avisa del proyecto que se pasó y de la campaña sin resultados", () => {
    const report = buildTrace(facts({ spend: [{ platform: "meta_ads", externalId: "100", name: "Norte", currency: "MXN", cents: 5_000, clicks: 3 }] }), range, {}, all);
    const titles = traceAlerts(report, null, projectRows([project("A")]), all).map((alert) => alert.title);
    expect(titles).toEqual(["A se pasó de su presupuesto", "Norte gastó sin traer prospectos"]);
  });
});

describe("calidad", () => {
  it("el mismo teléfono con lada, 52 o 521", () => {
    expect(new Set(["55 1234 5678", "+52 55 1234 5678", "5215512345678"].map(phoneKey))).toEqual(new Set(["5512345678"]));
    expect(phoneKey("12345")).toBeNull();
  });
  it("distingue atrasada, con error y sin conectar", () => {
    const now = at(20);
    expect(syncLine("meta_ads", undefined, now).status).toBe("sin_conectar");
    expect(syncLine("meta_ads", { lastAt: now - DAY, status: "ok", error: null, records: 1 }, now).status).toBe("atrasada");
    expect(syncLine("ga4", { lastAt: now - DAY, status: "ok", error: null, records: 1 }, now).status).toBe("ok");
    expect(syncLine("ga4", { lastAt: null, status: "error", error: "x", records: null }, now).status).toBe("error");
  });
});
