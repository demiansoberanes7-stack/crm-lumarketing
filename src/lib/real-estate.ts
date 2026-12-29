import { budgetCents } from "@/lib/lead-questions";
import { normalizeText } from "@/lib/search";

/**
 * Cuentas de la pantalla «Inmobiliario». Solo aritmética sobre lo capturado:
 * nunca suma monedas distintas, ni una venta con una renta mensual, y cuando
 * faltan datos devuelve `null` en vez de un cero.
 */
const DAY = 86_400_000;
/** Con menos comparables, una mediana dice más del azar que del mercado. */
export const MIN_COMPARABLES = 3;
/** Desde aquí un precio por m² se señala como alto o bajo. */
export const PRICE_GAP_PERCENT = 20;
export const QUIET_DAYS = 30;
export const EXPIRING_DAYS = 60;
const MIN_FORECAST_MONTHS = 3;

export type Operation = "venta" | "renta" | null;
export type PropertyFact = {
  id: string; name: string; priceCents: number; currency: string; available: boolean; createdAt: number;
  characteristics: Record<string, unknown>;
  /** Última negociación u oportunidad que la menciona. */
  lastInterestAt: number | null;
  /** Veces que se abrió su ficha pública en los últimos 30 días. */
  views: number;
};
export type ClosingFact = {
  id: string; propertyId: string; at: number; amountCents: number | null; currency: string;
  /** Precio de lista al abrir la negociación; sin ella no se sabe. */
  askingCents: number | null; askingCurrency: string | null;
  advisorId: string | null; advisor: string | null;
};
export type EarningFact = { closingId: string; currency: string; totalCents: number; paidCents: number };
export type RentalFact = { id: string; property: string | null; tenant: string; monthlyCents: number; currency: string; endDate: string; overdue: boolean };
export type SeekerFact = { id: string; name: string; ficha: Record<string, unknown> };
export type Goals = { teamCents: number | null; advisors: Record<string, number> };
export type RealEstateFacts = { properties: PropertyFact[]; closings: ClosingFact[]; earnings: EarningFact[]; rentals: RentalFact[]; seekers: SeekerFact[]; closingsWithoutProperty: number };

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
}

const read = (characteristics: Record<string, unknown>, ...names: string[]): string => {
  for (const name of names) {
    const found = Object.entries(characteristics).find(([key, value]) => normalizeText(key) === normalizeText(name) && String(value ?? "").trim());
    if (found) return String(found[1]).trim();
  }
  return "";
};

/** «1,250.5 m²» → 1250.5. Una medida en otra unidad no se convierte. */
export function squareMeters(value: string): number | null {
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(?:m2|m²|mts2?|mt2|metros(?: cuadrados)?)?\.?$/i.exec(value.trim());
  if (!match) return null;
  const number = Number(match[1]!.replace(/,/g, "") + (match[2] ?? ""));
  return number > 0 ? number : null;
}

export function operationOf(characteristics: Record<string, unknown>): Operation {
  const text = normalizeText(read(characteristics, "Operación"));
  const rent = /rent/.test(text);
  const sale = /vent|vend/.test(text);
  return rent === sale ? null : rent ? "renta" : "venta";
}

const kindOf = (item: PropertyFact) => read(item.characteristics, "Subtipo", "Tipo de propiedad");
const cityOf = (item: PropertyFact) => read(item.characteristics, "Ciudad", "Municipio");
/** Un terreno se compara por su terreno; lo demás, por lo construido. */
export function areaOf(item: PropertyFact): number | null {
  const kind = normalizeText(kindOf(item));
  if (/hectarea/.test(kind)) return null;
  return squareMeters(/terreno|lote/.test(kind)
    ? read(item.characteristics, "Superficie de terreno", "Terreno", "Superficie")
    : read(item.characteristics, "Superficie de construcción", "Construcción", "Superficie", "m²"));
}

const OPERATION_LABEL = { venta: "en venta", renta: "en renta" } as const;
const groupLabel = (item: PropertyFact) => {
  const operation = operationOf(item.characteristics);
  return [`${kindOf(item) || "Propiedad"}${operation ? ` ${OPERATION_LABEL[operation]}` : ""}`, cityOf(item)].filter(Boolean).join(", ");
};
const groupKey = (item: PropertyFact) => JSON.stringify([normalizeText(kindOf(item)), operationOf(item.characteristics), normalizeText(cityOf(item)), item.currency]);

export type Money = { currency: string; cents: number };
function byCurrency(rows: Money[]): Money[] {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.cents);
  return [...totals].map(([currency, cents]) => ({ currency, cents })).sort((a, b) => b.cents - a.cents);
}

export type PriceGroup = { label: string; currency: string; samples: number; medianCents: number; lowCents: number; highCents: number };
export type PriceFlag = { id: string; name: string; label: string; perMeterCents: number; medianCents: number; currency: string; percent: number };

/** Precio por m² de lo que hoy se ofrece, y lo que se sale de lo común frente a las demás. */
export function pricePerMeter(properties: PropertyFact[]): { groups: PriceGroup[]; flags: PriceFlag[]; withoutArea: number } {
  const offered = properties.filter((item) => item.available && item.priceCents > 0);
  const groups = new Map<string, { item: PropertyFact; value: number }[]>();
  let withoutArea = 0;
  for (const item of offered) {
    const area = areaOf(item);
    if (area === null) { withoutArea += 1; continue; }
    const key = groupKey(item);
    groups.set(key, [...(groups.get(key) ?? []), { item, value: item.priceCents / area }]);
  }
  const flags: PriceFlag[] = [];
  for (const rows of groups.values()) for (const row of rows) {
    const others = rows.filter((other) => other !== row).map((other) => other.value);
    const middle = others.length >= MIN_COMPARABLES ? median(others)! : null;
    if (!middle) continue;
    const percent = Math.round((row.value / middle - 1) * 100);
    if (Math.abs(percent) >= PRICE_GAP_PERCENT) flags.push({ id: row.item.id, name: row.item.name, label: groupLabel(row.item), perMeterCents: Math.round(row.value), medianCents: Math.round(middle), currency: row.item.currency, percent });
  }
  return {
    withoutArea,
    flags: flags.sort((a, b) => Math.abs(b.percent) - Math.abs(a.percent)),
    groups: [...groups.values()].map((rows) => {
      const values = rows.map((row) => row.value);
      return { label: groupLabel(rows[0]!.item), currency: rows[0]!.item.currency, samples: rows.length, medianCents: Math.round(median(values)!), lowCents: Math.round(Math.min(...values)), highCents: Math.round(Math.max(...values)) };
    }).sort((a, b) => b.samples - a.samples || a.label.localeCompare(b.label)),
  };
}

export type ListGap = { label: string; currency: string; samples: number; askingCents: number; closedCents: number; percent: number };
/** Precio de lista contra el de cierre. Solo cierres con negociación, que es donde quedó el precio de lista. */
export function listAgainstClose(closings: ClosingFact[], properties: Map<string, PropertyFact>): { groups: ListGap[]; medianPercent: number | null; samples: number } {
  const groups = new Map<string, { label: string; currency: string; asking: number; closed: number; samples: number }>();
  const gaps: number[] = [];
  for (const row of closings) {
    const property = properties.get(row.propertyId);
    if (!property || !row.amountCents || !row.askingCents || row.askingCurrency !== row.currency) continue;
    gaps.push((row.amountCents / row.askingCents - 1) * 100);
    const key = JSON.stringify([groupKey(property), row.currency]);
    const group = groups.get(key) ?? { label: groupLabel(property), currency: row.currency, asking: 0, closed: 0, samples: 0 };
    group.asking += row.askingCents; group.closed += row.amountCents; group.samples += 1;
    groups.set(key, group);
  }
  const middle = median(gaps);
  return {
    samples: gaps.length,
    medianPercent: middle === null ? null : Math.round(middle * 10) / 10,
    groups: [...groups.values()].map((group) => ({ label: group.label, currency: group.currency, samples: group.samples, askingCents: Math.round(group.asking / group.samples), closedCents: Math.round(group.closed / group.samples), percent: Math.round((group.closed / group.asking - 1) * 1000) / 10 })).sort((a, b) => b.samples - a.samples),
  };
}

export type Forecast = { months: { month: string; count: number; soldCents: number }[]; next: { month: string; count: number; lowCount: number; highCount: number; soldCents: number; lowCents: number; highCents: number } | null; monthsWithClosings: number };
const shiftMonth = (month: string, by: number) => {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year!, index! - 1 + by, 1)).toISOString().slice(0, 7);
};
/**
 * Lo esperable el mes que viene: promedio de los tres últimos meses completos,
 * entre el más bajo y el más alto de los últimos seis. Con menos de tres meses
 * con cierres no se pronostica.
 */
export function forecastClosings(closings: { month: string; soldCents: number }[], currentMonth: string): Forecast {
  const months = Array.from({ length: 12 }, (_, index) => shiftMonth(currentMonth, index - 11)).map((month) => {
    const rows = closings.filter((row) => row.month === month);
    return { month, count: rows.length, soldCents: rows.reduce((total, row) => total + row.soldCents, 0) };
  });
  const complete = months.slice(5, 11);
  const recent = complete.slice(-3);
  const monthsWithClosings = months.slice(0, 11).filter((row) => row.count > 0).length;
  const average = (key: "count" | "soldCents") => recent.reduce((total, row) => total + row[key], 0) / recent.length;
  return {
    months, monthsWithClosings,
    next: complete.filter((row) => row.count > 0).length < MIN_FORECAST_MONTHS ? null : {
      month: shiftMonth(currentMonth, 1),
      count: Math.round(average("count") * 10) / 10, soldCents: Math.round(average("soldCents")),
      lowCount: Math.min(...complete.map((row) => row.count)), highCount: Math.max(...complete.map((row) => row.count)),
      lowCents: Math.min(...complete.map((row) => row.soldCents)), highCents: Math.max(...complete.map((row) => row.soldCents)),
    },
  };
}

export type Match = { id: string; name: string; options: { id: string; name: string; priceCents: number; currency: string; reasons: string[] }[] };
/**
 * Propiedades disponibles para quien ya dijo qué busca. Lo que contradiga lo
 * que pidió se descarta, y cada opción dice por qué salió.
 */
export function matchSeekers(seekers: SeekerFact[], properties: PropertyFact[]): Match[] {
  const offered = properties.filter((item) => item.available && item.priceCents > 0);
  return seekers.flatMap((person) => {
    const wants = (key: string) => normalizeText(String(person.ficha[key] ?? ""));
    const operation = /rent/.test(wants("operacion")) ? "renta" : /compr/.test(wants("operacion")) ? "venta" : null;
    const kind = wants("tipo_inmueble");
    const zone = wants("zona_interes");
    const budget = budgetCents(person.ficha.presupuesto);
    const options = offered.flatMap((item) => {
      const reasons: string[] = [];
      const itsKind = normalizeText(kindOf(item));
      const its = operationOf(item.characteristics);
      if (operation && its !== operation) return [];
      if (kind && itsKind && itsKind !== kind) return [];
      if (budget) {
        // El presupuesto se captura en pesos: de una propiedad en dólares no se sabe si le alcanza.
        if (item.currency !== "MXN" || item.priceCents > budget) return [];
        reasons.push("Dentro de su presupuesto");
      }
      const places = [read(item.characteristics, "Colonia"), cityOf(item)].filter((place) => place && zone && (zone.includes(normalizeText(place)) || normalizeText(place).includes(zone)));
      if (places.length > 0) reasons.push(`En ${places[0]}`);
      // Sin presupuesto ni zona, «es casa y se vende» no basta para recomendarla.
      if (reasons.length === 0) return [];
      if (kind && itsKind === kind) reasons.push(kindOf(item));
      return [{ id: item.id, name: item.name, priceCents: item.priceCents, currency: item.currency, reasons }];
    }).sort((a, b) => b.reasons.length - a.reasons.length || b.priceCents - a.priceCents).slice(0, 3);
    return options.length ? [{ id: person.id, name: person.name, options }] : [];
  });
}

export type AdvisorRow = { id: string | null; name: string; closings: number; sold: Money[]; rented: Money[]; earned: Money[]; goalCents: number | null; monthCents: number };
export type RealEstateReport = {
  closings: number; previousClosings: number; sold: Money[]; rented: Money[]; unknownOperation: Money[]; withoutAmount: number; closingsWithoutProperty: number;
  /** `null` sin permiso para ver finanzas. */
  earned: Money[] | null; collected: Money[] | null;
  medianDaysToClose: number | null;
  inventory: { available: number; medianDays: number | null };
  quiet: { id: string; name: string; days: number; views: number }[];
  price: ReturnType<typeof pricePerMeter>;
  gap: ReturnType<typeof listAgainstClose>;
  rentals: { active: number; monthly: Money[]; attention: { id: string; name: string; tenant: string; endDate: string; days: number; overdue: boolean }[] };
  advisors: AdvisorRow[];
  goal: { goalCents: number | null; monthCents: number; percent: number | null };
  forecast: Forecast;
  matches: Match[];
};

export function buildRealEstate(facts: RealEstateFacts, options: {
  range: { from: number; to: number }; now: number; today: string; monthOf: (at: number) => string;
  money: boolean; goals: Goals; advisorId: string | null; members: { id: string; name: string }[];
}): RealEstateReport {
  const { range, now, monthOf, money } = options;
  const properties = new Map(facts.properties.map((item) => [item.id, item]));
  const operation = (row: ClosingFact): Operation => operationOf(properties.get(row.propertyId)?.characteristics ?? {});
  const inRange = (from: number, to: number) => facts.closings.filter((row) => row.at >= from && row.at <= to);
  const current = inRange(range.from, range.to);
  const amounts = (rows: ClosingFact[], kind: Operation) => byCurrency(rows.flatMap((row) => (row.amountCents && operation(row) === kind ? [{ currency: row.currency, cents: row.amountCents }] : [])));
  const earnings = (rows: ClosingFact[], key: "totalCents" | "paidCents") => {
    const ids = new Set(rows.map((row) => row.id));
    return byCurrency(facts.earnings.filter((row) => ids.has(row.closingId) && row[key] > 0).map((row) => ({ currency: row.currency, cents: row[key] })));
  };
  /** Lo vendido en pesos: es la moneda de las metas. */
  const soldPesos = (rows: ClosingFact[]) => rows.reduce((total, row) => total + (operation(row) === "venta" && row.currency === "MXN" ? row.amountCents ?? 0 : 0), 0);
  const month = monthOf(now);
  const thisMonth = facts.closings.filter((row) => monthOf(row.at) === month && row.at <= now);
  const goalCents = options.advisorId ? options.goals.advisors[options.advisorId] ?? null : options.goals.teamCents;
  const monthCents = soldPesos(thisMonth);
  const people = new Map<string | null, string>(options.members.map((item) => [item.id, item.name]));
  for (const row of current) if (!people.has(row.advisorId)) people.set(row.advisorId, row.advisorId ? row.advisor ?? "Ya no está en el equipo" : "Sin asesor");
  const available = facts.properties.filter((item) => item.available);
  const daysSince = (at: number) => Math.max(0, Math.floor((now - at) / DAY));
  const daysToClose = current.flatMap((row) => {
    const property = properties.get(row.propertyId);
    // Una propiedad dada de alta después de cerrarla no dice cuánto tardó.
    return property && row.at > property.createdAt ? [(row.at - property.createdAt) / DAY] : [];
  });
  const middleDays = median(daysToClose);
  const inventoryDays = median(available.map((item) => daysSince(item.createdAt)));
  const daysLeft = (date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${options.today}T00:00:00Z`)) / DAY);
  return {
    closings: current.length, previousClosings: inRange(range.from - (range.to - range.from) - 1, range.from - 1).length,
    sold: amounts(current, "venta"), rented: amounts(current, "renta"), unknownOperation: amounts(current, null),
    withoutAmount: current.filter((row) => !row.amountCents).length, closingsWithoutProperty: facts.closingsWithoutProperty,
    earned: money ? earnings(current, "totalCents") : null, collected: money ? earnings(current, "paidCents") : null,
    medianDaysToClose: middleDays === null ? null : Math.round(middleDays),
    inventory: { available: available.length, medianDays: inventoryDays === null ? null : Math.round(inventoryDays) },
    quiet: available.filter((item) => daysSince(item.createdAt) >= QUIET_DAYS && (item.lastInterestAt === null || daysSince(item.lastInterestAt) >= QUIET_DAYS))
      .map((item) => ({ id: item.id, name: item.name, days: daysSince(item.lastInterestAt ?? item.createdAt), views: item.views })).sort((a, b) => b.days - a.days),
    price: pricePerMeter(facts.properties),
    gap: listAgainstClose(current, properties),
    rentals: {
      active: facts.rentals.length, monthly: byCurrency(facts.rentals.map((row) => ({ currency: row.currency, cents: row.monthlyCents }))),
      attention: facts.rentals.map((row) => ({ id: row.id, name: row.property ?? "Renta sin propiedad ligada", tenant: row.tenant, endDate: row.endDate, days: daysLeft(row.endDate), overdue: row.overdue }))
        .filter((row) => row.days <= EXPIRING_DAYS || row.overdue).sort((a, b) => a.days - b.days),
    },
    advisors: options.advisorId ? [] : [...people].map(([id, name]) => {
      const rows = current.filter((row) => row.advisorId === id);
      return { id, name, closings: rows.length, sold: amounts(rows, "venta"), rented: amounts(rows, "renta"), earned: money ? earnings(rows, "totalCents") : [], goalCents: id ? options.goals.advisors[id] ?? null : null, monthCents: soldPesos(thisMonth.filter((row) => row.advisorId === id)) };
    }).filter((row) => row.closings > 0 || row.goalCents !== null || row.monthCents > 0).sort((a, b) => b.closings - a.closings || a.name.localeCompare(b.name)),
    goal: { goalCents, monthCents, percent: goalCents ? Math.round((monthCents / goalCents) * 100) : null },
    forecast: forecastClosings(facts.closings.map((row) => ({ month: monthOf(row.at), soldCents: soldPesos([row]) })), month),
    matches: matchSeekers(facts.seekers, facts.properties).slice(0, 10),
  };
}
