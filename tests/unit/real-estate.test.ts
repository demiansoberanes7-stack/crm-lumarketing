import { describe, expect, it } from "vitest";
import { areaOf, buildRealEstate, forecastClosings, listAgainstClose, matchSeekers, operationOf, pricePerMeter, squareMeters, type ClosingFact, type PropertyFact, type RealEstateFacts } from "@/lib/real-estate";

const NOW = Date.parse("2026-12-15T18:00:00Z");
const DAY = 86_400_000;
const home = (id: string, over: Partial<PropertyFact> = {}, extra: Record<string, unknown> = {}): PropertyFact => ({
  id, name: `Casa ${id}`, priceCents: 200_000_000, currency: "MXN", available: true, createdAt: NOW - 10 * DAY, lastInterestAt: null, views: 0,
  characteristics: { Subtipo: "Casa", Operación: "Venta", Ciudad: "Tijuana", Colonia: "Playas", "Superficie de construcción": "100", ...extra }, ...over,
});
const sale = (id: string, propertyId: string, over: Partial<ClosingFact> = {}): ClosingFact => ({ id, propertyId, at: NOW - DAY, amountCents: 190_000_000, currency: "MXN", askingCents: 200_000_000, askingCurrency: "MXN", advisorId: "ana", advisor: "Ana", ...over });
const build = (facts: Partial<RealEstateFacts>, over: Partial<Parameters<typeof buildRealEstate>[1]> = {}) => buildRealEstate(
  { properties: [], closings: [], earnings: [], rentals: [], seekers: [], closingsWithoutProperty: 0, ...facts },
  { range: { from: NOW - 30 * DAY, to: NOW }, now: NOW, today: "2026-12-15", monthOf: (at) => new Date(at).toISOString().slice(0, 7), money: true, goals: { teamCents: null, advisors: {} }, advisorId: null, members: [{ id: "ana", name: "Ana" }], ...over });

describe("lectura de la ficha", () => {
  it("lee la superficie solo si está en metros", () => {
    expect(squareMeters("1,250.5 m²")).toBe(1250.5);
    expect(squareMeters("180")).toBe(180);
    for (const value of ["2 ha", "", "0", "120 a 150", "abc"]) expect(squareMeters(value)).toBeNull();
  });
  it("un terreno usa su terreno y lo demás lo construido", () => {
    expect(areaOf(home("a", {}, { "Superficie de terreno": "300" }))).toBe(100);
    expect(areaOf(home("b", {}, { Subtipo: "Terreno", "Superficie de terreno": "300" }))).toBe(300);
    expect(areaOf(home("c", {}, { Subtipo: "Hectáreas", "Superficie de terreno": "3" }))).toBeNull();
  });
  it("no adivina la operación", () => {
    expect(operationOf({ operacion: "En renta" })).toBe("renta");
    expect(operationOf({ Operación: "Venta o renta" })).toBeNull();
    expect(operationOf({})).toBeNull();
  });
});

describe("precios", () => {
  it("señala lo que se aparta solo con suficientes parecidas", () => {
    const three = [home("1"), home("2"), home("3", { priceCents: 400_000_000 })];
    expect(pricePerMeter(three).flags).toEqual([]);
    const report = pricePerMeter([...three, home("4"), home("5", {}, { "Superficie de construcción": "" })]);
    expect(report.flags.map((item) => [item.id, item.percent])).toEqual([["3", 100]]);
    expect(report).toMatchObject({ withoutArea: 1, groups: [{ label: "Casa en venta, Tijuana", samples: 4, medianCents: 2_000_000 }] });
  });
  it("no mezcla monedas, operaciones ni ciudades", () => {
    expect(pricePerMeter([home("1"), home("2", { currency: "USD" }), home("3", {}, { Operación: "Renta" }), home("4", {}, { Ciudad: "Rosarito" })]).groups).toHaveLength(4);
  });
  it("compara lista y cierre solo con la misma moneda y ambos montos", () => {
    const properties = new Map([["1", home("1")]]);
    const report = listAgainstClose([sale("a", "1"), sale("b", "1", { askingCurrency: "USD" }), sale("c", "1", { amountCents: null }), sale("d", "1", { askingCents: null })], properties);
    expect(report).toMatchObject({ samples: 1, medianPercent: -5, groups: [{ percent: -5 }] });
  });
});

describe("resumen", () => {
  it("vacío no inventa cifras", () => {
    const report = build({});
    expect(report).toMatchObject({ closings: 0, sold: [], medianDaysToClose: null, goal: { percent: null }, inventory: { available: 0, medianDays: null } });
    expect(report.forecast.next).toBeNull();
  });
  it("separa ventas, rentas y monedas, y compara con el período anterior", () => {
    const report = build({
      properties: [home("1", { available: false }), home("2", { available: false }, { Operación: "Renta" }), home("3", { available: false })],
      closings: [sale("a", "1"), sale("b", "2", { amountCents: 1_500_000 }), sale("c", "3", { currency: "USD", amountCents: 9_000_000 }), sale("d", "1", { at: NOW - 40 * DAY })],
    });
    expect(report).toMatchObject({ closings: 3, previousClosings: 1, rented: [{ currency: "MXN", cents: 1_500_000 }], medianDaysToClose: 9 });
    expect(report.sold).toEqual([{ currency: "MXN", cents: 190_000_000 }, { currency: "USD", cents: 9_000_000 }]);
  });
  it("la ganancia solo sale con permiso", () => {
    const facts = { properties: [home("1")], closings: [sale("a", "1")], earnings: [{ closingId: "a", currency: "MXN", totalCents: 9_500_000, paidCents: 1_000_000 }] };
    expect(build(facts).earned).toEqual([{ currency: "MXN", cents: 9_500_000 }]);
    const hidden = build(facts, { money: false });
    expect([hidden.earned, hidden.collected, hidden.advisors[0]!.earned]).toEqual([null, null, []]);
  });
  it("la meta cuenta ventas del mes en pesos, la del equipo o la de la persona", () => {
    const facts = { properties: [home("1")], closings: [sale("a", "1"), sale("b", "1", { at: NOW - 20 * DAY })] };
    const goals = { teamCents: 380_000_000, advisors: { ana: 190_000_000 } };
    expect(build(facts, { goals }).goal.percent).toBe(50);
    expect(build(facts, { goals, advisorId: "ana" })).toMatchObject({ goal: { percent: 100 }, advisors: [] });
  });
  it("avisa de lo quieto y de las rentas que vencen o deben", () => {
    const rental = { id: "r", property: "Local", tenant: "Luis", monthlyCents: 1_000_000, currency: "MXN", endDate: "2027-01-10", overdue: false };
    const report = build({
      properties: [home("nueva"), home("quieta", { createdAt: NOW - 50 * DAY }), home("activa", { createdAt: NOW - 50 * DAY, lastInterestAt: NOW - DAY })],
      rentals: [rental, { ...rental, id: "lejos", endDate: "2027-12-01" }, { ...rental, id: "debe", endDate: "2027-12-01", overdue: true }],
    });
    expect(report.quiet).toMatchObject([{ id: "quieta", days: 50 }]);
    expect(report.rentals.attention.map((row) => [row.id, row.days])).toEqual([["r", 26], ["debe", 351]]);
  });
});

describe("pronóstico y opciones", () => {
  it("pide tres meses con cierres y no cuenta el mes en curso", () => {
    const rows = ["2026-11", "2026-10"].map((month) => ({ month, soldCents: 100 }));
    expect(forecastClosings([...rows, { month: "2026-12", soldCents: 100 }], "2026-12").next).toBeNull();
    expect(forecastClosings([...rows, { month: "2026-09", soldCents: 400 }], "2026-12").next).toEqual({ month: "2027-01", count: 1, lowCount: 0, highCount: 1, soldCents: 200, lowCents: 0, highCents: 400 });
  });
  it("ofrece solo lo que no contradice lo que pidió", () => {
    const ask = (ficha: Record<string, unknown>) => matchSeekers([{ id: "p", name: "Eva", ficha }], [home("1"), home("2", { priceCents: 900_000_000 }), home("3", {}, { Operación: "Renta" }), home("4", { available: false }), home("5", { currency: "USD", priceCents: 1_000_000 })])[0]?.options.map((item) => item.id) ?? [];
    expect(ask({ presupuesto: "$2,500,000.00", operacion: "Comprar", tipo_inmueble: "Casa", zona_interes: "Playas de Tijuana" })).toEqual(["1"]);
    expect(ask({ operacion: "Comprar", tipo_inmueble: "Casa" })).toEqual([]);
    expect(ask({ presupuesto: "$100,000.00" })).toEqual([]);
  });
});
