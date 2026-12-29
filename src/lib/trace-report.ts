import { attributionOf, evidenceOf, type Evidence } from "@/lib/attribution";
import { campaignKey } from "@/lib/acquisition-report";
import { projectFinance } from "@/lib/project-control";

/**
 * Del anuncio al ingreso. Aquí están TODAS las reglas de los números; el
 * servidor solo trae los registros. El detalle de un indicador sale de esta
 * misma cuenta, así que un número y su lista nunca se contradicen.
 * Las reglas en palabras: docs/trazabilidad.md.
 */
export type TraceTouch = {
  id: string; at: number; platform: string | null; source: string | null; clickType: string | null;
  campaignExternalId: string | null; campaignId: string | null; campaignName: string | null; utmCampaign: string | null;
  adExternalId: string | null; adName: string | null; adSetName: string | null; clickId: string | null;
};
export type TracePerson = {
  id: string; name: string; archived: boolean; createdAt: number; advisorId: string | null; advisor: string | null;
  source: string | null; touches: TraceTouch[]; conversationAt: number | null; opportunityAt: number | null; qualifiedAt: number | null;
  closedAt: number | null; products: string[];
};
export type TraceQuote = { id: string; number: string; contactId: string | null; status: string; cents: number; currency: string; createdAt: number; acceptedAt: number | null };
/** Cobro o negociación cerrada. Sin moneda = pesos. */
export type TraceMoney = { id: string; contactId: string | null; at: number; cents: number | null; currency?: string; label: string; href?: string };
export type TraceSpend = { platform: string; externalId: string; name: string; currency: string; cents: number; clicks: number };
export type TraceCampaign = { id: string; platform: string; externalId: string | null; name: string };
export type TraceProject = {
  id: string; name: string; contactId: string | null; client: string | null; service: string | null; status: string; progress: number;
  advisor: string | null; startAt: number | null; endAt: number | null; tasks: number; tasksDone: number;
  quotes: { id: string; cents: number }[]; payments: { id: string; cents: number }[];
  expenseCents: number; minutes: number; budgetCents: number | null; budgetMinutes: number | null; hourlyCostCents: number | null;
};
export type TraceFacts = {
  people: TracePerson[]; quotes: TraceQuote[]; closings: TraceMoney[]; payments: TraceMoney[];
  spend: TraceSpend[]; campaigns: TraceCampaign[]; projects: TraceProject[];
};
export type TraceModel = "adquisicion" | "cierre";
export type TraceFilter = { source?: string; campaign?: string; client?: string; product?: string; project?: string; model?: TraceModel };
export type TraceRange = { from: number; to: number };

export const NO_CAMPAIGN = "sin-campana";
export const NO_SOURCE = "Sin origen registrado";
export const NO_CLIENT = "Sin cliente ligado";

export const TRACE_INDICATORS = {
  prospectos: "Prospectos", conversaciones: "Con conversación", oportunidades: "Con oportunidad", calificados: "Calificados",
  cotizados: "Con cotización", clientes: "Clientes con venta", ventas: "Ventas", cobros: "Cobros", cotizaciones: "Cotizaciones sin respuesta",
} as const;
export type TraceIndicator = keyof typeof TRACE_INDICATORS;
export type TraceRecord = { id: string; title: string; detail: string; at: number; cents: number | null; currency: string; campaign: string; evidence: Evidence; href: string | null };

type Place = { key: string; name: string; adKey: string | null; adName: string | null; adSet: string | null; platform: string | null; evidence: Evidence };
const NOWHERE: Place = { key: NO_CAMPAIGN, name: "Sin campaña registrada", adKey: null, adName: null, adSet: null, platform: null, evidence: "desconocida" };
const CLICK_PLATFORM: Record<string, string> = { gclid: "Google Ads", gbraid: "Google Ads", wbraid: "Google Ads", fbclid: "Meta", ttclid: "TikTok", msclkid: "Microsoft Ads" };

/** Con los números de la plataforma primero; el nombre solo une cuando una única campaña se llama así. */
export function campaignFinder(campaigns: TraceCampaign[], spend: TraceSpend[]) {
  const byId = new Map<string, { key: string; name: string }>();
  const byExternal = new Map<string, { key: string; name: string }>();
  const byName = new Map<string, Set<string>>();
  const names = new Map<string, string>();
  const add = (key: string, name: string, externalId: string | null, platform: string) => {
    if (!names.has(key)) names.set(key, name);
    if (externalId) byExternal.set(`${platform}:${externalId}`, { key, name: names.get(key)! });
    const same = byName.get(campaignKey(name)) ?? new Set<string>();
    same.add(key);
    byName.set(campaignKey(name), same);
  };
  for (const row of spend) add(`${row.platform}:${row.externalId}`, row.name, row.externalId, row.platform);
  for (const row of campaigns) {
    const key = row.externalId ? `${row.platform}:${row.externalId}` : `crm:${row.id}`;
    add(key, row.name, row.externalId, row.platform);
    byId.set(row.id, { key, name: names.get(key)! });
  }
  return (touch: TraceTouch | null): Place => {
    if (!touch) return NOWHERE;
    const evidence = evidenceOf(touch);
    if (evidence === "desconocida") return NOWHERE;
    const ad = { adKey: touch.adExternalId, adName: touch.adName ?? touch.adExternalId, adSet: touch.adSetName, platform: touch.platform, evidence };
    if (touch.campaignExternalId) {
      const known = byExternal.get(`${touch.platform}:${touch.campaignExternalId}`);
      return { ...ad, key: known?.key ?? `${touch.platform}:${touch.campaignExternalId}`, name: known?.name ?? touch.campaignName ?? touch.campaignExternalId };
    }
    const own = touch.campaignId ? byId.get(touch.campaignId) : undefined;
    if (own) return { ...ad, ...own };
    const written = (touch.campaignName ?? touch.utmCampaign)?.trim();
    if (written) {
      // Hay quien pone el número de la campaña en utm_campaign.
      const numbered = [...byExternal].filter(([key]) => key.endsWith(`:${written}`)).map(([, value]) => value);
      if (numbered.length === 1) return { ...ad, ...numbered[0]! };
      const same = [...(byName.get(campaignKey(written)) ?? [])];
      return same.length === 1 ? { ...ad, key: same[0]!, name: names.get(same[0]!)! } : { ...ad, key: `nombre:${campaignKey(written)}`, name: written };
    }
    if (touch.adExternalId) return { ...ad, key: `anuncio:${touch.adExternalId}`, name: `Anuncio ${touch.adName ?? touch.adExternalId}, campaña por identificar` };
    const platform = CLICK_PLATFORM[touch.clickType ?? ""] ?? "Anuncio";
    return { ...ad, key: `clic:${platform}`, name: `${platform}, campaña por identificar` };
  };
}

/** Los totales van en pesos; lo de otra moneda se cuenta aparte, nunca convertido ni sumado. */
const pesosOf = (row: { cents: number | null; currency?: string }) => ((row.currency ?? "MXN") === "MXN" ? row.cents ?? 0 : 0);

type Deal = { id: string; contactId: string | null; at: number; cents: number | null; currency: string; label: string; href: string | null };

/**
 * Una venta es una cotización aceptada o una negociación cerrada. Quien solo
 * tiene la marca de cierre cuenta como venta sin monto: se sabe que compró, no
 * por cuánto, y no se inventa.
 */
export function dealsOf(facts: Pick<TraceFacts, "people" | "quotes" | "closings">): Deal[] {
  const deals: Deal[] = [
    ...facts.quotes.filter((row) => row.status === "accepted" && row.acceptedAt !== null)
      .map((row) => ({ id: row.id, contactId: row.contactId, at: row.acceptedAt!, cents: row.cents, currency: row.currency, label: `Cotización ${row.number}`, href: `/quotes?q=${encodeURIComponent(row.number)}` })),
    ...facts.closings.map((row) => ({ id: row.id, contactId: row.contactId, at: row.at, cents: row.cents, currency: row.currency ?? "MXN", label: row.label, href: row.href ?? "/expedientes" })),
  ];
  const sold = new Set(deals.map((row) => row.contactId));
  for (const person of facts.people) {
    if (person.closedAt !== null && !sold.has(person.id)) deals.push({ id: person.id, contactId: person.id, at: person.closedAt, cents: null, currency: "MXN", label: "Cierre marcado sin monto", href: `/contacts?contact=${person.id}` });
  }
  return deals;
}

export type TraceRow = {
  key: string; name: string; platform: string | null; parent: string | null;
  prospects: number; qualified: number; quoted: number; customers: number; sales: number;
  contractedCents: number; collectedCents: number | null;
  spendCents: number | null; currency: string | null;
  /** Inversión entre prospectos, inversión entre clientes nuevos y cobrado entre inversión. */
  costPerLeadCents: number | null; costPerCustomerCents: number | null; roas: number | null;
};
export type TraceProjectRow = {
  id: string; name: string; client: string; service: string; status: string; advisor: string | null; progress: number; tasks: number; tasksDone: number; startAt: number | null; endAt: number | null;
  contractedCents: number; collectedCents: number; pendingCents: number; expenseCents: number; laborCents: number; costCents: number; estimatedCostCents: number;
  budgetCents: number | null; availableCents: number | null; profitCents: number | null; marginPercent: number | null; minutes: number; budgetMinutes: number | null; sharedQuotes: number;
};
export type TraceProfitGroup = { name: string; projects: number; contractedCents: number; collectedCents: number; costCents: number; profitCents: number | null; marginPercent: number | null };
export type TraceAlert = { tone: "danger" | "warning" | "success" | "info"; title: string; detail: string; indicator?: TraceIndicator; campaign?: string };

export type TraceTotals = {
  prospects: number; conversations: number; opportunities: number; qualified: number; quoted: number; customers: number; sales: number; salesWithoutAmount: number;
  contractedCents: number; collectedCents: number | null; pendingQuotes: number; foreign: number; foreignPayments: number;
  spendCents: number | null; spendCurrency: string | null; costPerLeadCents: number | null; costPerCustomerCents: number | null; roas: number | null;
  coverage: Record<Evidence, number>;
  /** Ventas y cobros que no se pueden atribuir porque no dicen de quién son. */
  orphanSales: number; orphanCollectedCents: number | null;
};
export type TraceReport = {
  totals: TraceTotals;
  funnel: { key: TraceIndicator; label: string; count: number; medianDays: number | null }[];
  byCampaign: TraceRow[]; byAd: TraceRow[]; bySource: TraceRow[]; byAdvisor: (TraceRow & { medianDays: number | null })[];
  options: { sources: string[]; campaigns: { key: string; name: string }[]; clients: { id: string; name: string }[]; products: string[]; projects: { id: string; name: string }[] };
};

const DAY = 86_400_000;
const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Math.round((sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2) * 10) / 10;
};
const within = (range: TraceRange, at: number | null): at is number => at !== null && at >= range.from && at <= range.to;
const uniqueSorted = (values: (string | null)[]) => [...new Set(values.filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b, "es"));

const earliest = (values: (number | null)[]) => values.reduce<number | null>((low, value) => (value === null ? low : low === null ? value : Math.min(low, value)), null);

/**
 * Dos fichas que el equipo confirmó como la misma persona cuentan una vez: la
 * más antigua lleva las fechas, los toques, las ventas y los cobros de todas.
 * Es solo para la cuenta; las fichas siguen separadas en la base.
 */
export function joinPeople(facts: TraceFacts, links: [string, string][]): TraceFacts {
  if (!links.length) return facts;
  const parent = new Map(facts.people.map((person) => [person.id, person.id]));
  const root = (id: string): string => { const up = parent.get(id)!; return up === id ? id : root(up); };
  for (const [a, b] of links) if (parent.has(a) && parent.has(b)) parent.set(root(a), root(b));
  const groups = new Map<string, TracePerson[]>();
  for (const person of facts.people) groups.set(root(person.id), [...(groups.get(root(person.id)) ?? []), person]);
  const main = new Map<string, string>();
  const people = [...groups.values()].map((group) => {
    const [first, ...rest] = [...group].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)) as [TracePerson, ...TracePerson[]];
    for (const person of group) main.set(person.id, first.id);
    if (!rest.length) return first;
    const pick = (key: "conversationAt" | "opportunityAt" | "qualifiedAt" | "closedAt") => earliest(group.map((person) => person[key]));
    const advised = [first, ...rest].find((person) => person.advisorId);
    return {
      ...first, archived: group.every((person) => person.archived), advisorId: advised?.advisorId ?? null, advisor: advised?.advisor ?? null,
      source: [first, ...rest].find((person) => person.source)?.source ?? null,
      touches: [...new Map(group.flatMap((person) => person.touches).map((touch) => [touch.id, touch])).values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)),
      conversationAt: pick("conversationAt"), opportunityAt: pick("opportunityAt"), qualifiedAt: pick("qualifiedAt"), closedAt: pick("closedAt"),
      products: [...new Set(group.flatMap((person) => person.products))],
    };
  });
  const move = <T extends { contactId: string | null }>(rows: T[]) => rows.map((row) => (row.contactId && main.has(row.contactId) ? { ...row, contactId: main.get(row.contactId)! } : row));
  return { ...facts, people, quotes: move(facts.quotes), closings: move(facts.closings), payments: move(facts.payments), projects: move(facts.projects) };
}

/** Lo que pasó en el período, ya con su persona, su campaña y los filtros aplicados. */
export function selectTrace(facts: TraceFacts, range: TraceRange, filter: TraceFilter = {}) {
  const find = campaignFinder(facts.campaigns, facts.spend);
  const model = filter.model ?? "adquisicion";
  const people = new Map(facts.people.map((person) => [person.id, person]));
  const touches = new Map(facts.people.map((person) => [person.id, person.touches.map((touch) => ({ ...touch, occurredAt: new Date(touch.at) }))]));
  const placeAt = (contactId: string | null, soldAt: number | null): Place => {
    const own = contactId ? touches.get(contactId) : undefined;
    if (!own) return NOWHERE;
    const result = attributionOf(own, soldAt === null ? null : new Date(soldAt));
    return find((model === "cierre" ? result.closing : result.acquisition) as TraceTouch | null);
  };
  const project = filter.project ? facts.projects.find((row) => row.id === filter.project) : undefined;
  const personFits = (person: TracePerson | undefined) => {
    if (!person) return !filter.source && !filter.client && !filter.product && !filter.project;
    return (!filter.source || (person.source ?? NO_SOURCE) === filter.source) && (!filter.client || person.id === filter.client)
      && (!filter.product || person.products.includes(filter.product)) && (!filter.project || (project !== undefined && project.contactId === person.id));
  };
  const placeFits = (place: Place) => !filter.campaign || place.key === filter.campaign;
  const allDeals = dealsOf(facts);
  /** Un cobro se atribuye con la venta que paga: un anuncio visto después de comprar no trajo ese dinero. */
  const saleBefore = (contactId: string | null, at: number) => allDeals.filter((deal) => deal.contactId === contactId && deal.at <= at).sort((a, b) => b.at - a.at)[0]?.at ?? at;

  // Un proyecto elegido deja sus propias ventas y cobros, no los demás del mismo cliente.
  const projectQuotes = project && new Set(project.quotes.map((row) => row.id));
  const projectPayments = project && new Set(project.payments.map((row) => row.id));
  const prospects = facts.people.filter((person) => !person.archived && within(range, person.createdAt) && personFits(person))
    .map((person) => ({ person, place: placeAt(person.id, null) })).filter((row) => placeFits(row.place));
  const tie = <T extends { contactId: string | null }>(row: T, soldAt: number) => ({ row, person: row.contactId ? people.get(row.contactId) : undefined, place: placeAt(row.contactId, soldAt) });
  const deals = allDeals.filter((deal) => within(range, deal.at) && (!projectQuotes || projectQuotes.has(deal.id))).map((deal) => tie(deal, deal.at)).filter((item) => personFits(item.person) && placeFits(item.place));
  const payments = facts.payments.filter((payment) => within(range, payment.at) && (!projectPayments || projectPayments.has(payment.id)))
    .map((payment) => tie(payment, saleBefore(payment.contactId, payment.at))).filter((item) => personFits(item.person) && placeFits(item.place));
  const pendingQuotes = facts.quotes.filter((quote) => quote.status === "sent" && within(range, quote.createdAt) && (!projectQuotes || projectQuotes.has(quote.id)))
    .map((quote) => tie(quote, quote.createdAt)).filter((item) => personFits(item.person) && placeFits(item.place));
  // Meta y Google reportan por campaña completa: con otro filtro no hay forma honesta de repartirlo.
  const divisible = !filter.source && !filter.client && !filter.product && !filter.project;
  const spend = divisible ? facts.spend.map((row) => ({ ...row, key: `${row.platform}:${row.externalId}` })).filter((row) => !filter.campaign || row.key === filter.campaign) : null;
  return { prospects, deals, payments, pendingQuotes, spend, quotes: facts.quotes, allDeals };
}
type Selection = ReturnType<typeof selectTrace>;

/** `money`: ve cobros. `invest`: ve la inversión, que es de todo el negocio. */
export function buildTrace(facts: TraceFacts, range: TraceRange, filter: TraceFilter, access: { money: boolean; invest: boolean }): TraceReport {
  const selection = selectTrace(facts, range, filter);
  const { prospects, deals, payments, pendingQuotes } = selection;
  const spend = access.invest ? selection.spend : null;
  const quotedContacts = new Map<string, number>();
  for (const quote of facts.quotes) if (quote.contactId && quote.status !== "draft") quotedContacts.set(quote.contactId, Math.min(quotedContacts.get(quote.contactId) ?? Infinity, quote.createdAt));
  const firstDeal = new Map<string, number>();
  for (const deal of selection.allDeals) if (deal.contactId) firstDeal.set(deal.contactId, Math.min(firstDeal.get(deal.contactId) ?? Infinity, deal.at));
  const firstPayment = new Map<string, number>();
  for (const payment of facts.payments) if (payment.contactId) firstPayment.set(payment.contactId, Math.min(firstPayment.get(payment.contactId) ?? Infinity, payment.at));

  // Con dos monedas en la inversión no se suma nada: sería un total falso.
  const currencies = spend ? [...new Set(spend.filter((row) => row.cents > 0).map((row) => row.currency))] : [];
  const currency = currencies.length === 1 ? currencies[0]! : null;

  const table = (keyOfPlace: (item: { person: TracePerson | undefined; place: Place }) => { key: string; name: string; platform?: string | null; parent?: string | null } | null, spendRows?: { key: string; name: string; platform: string; cents: number; currency: string }[]): TraceRow[] => {
    const rows = new Map<string, TraceRow & { buyers: Set<string> }>();
    const row = (group: { key: string; name: string; platform?: string | null; parent?: string | null }) => {
      let current = rows.get(group.key);
      if (!current) {
        current = { key: group.key, name: group.name, platform: group.platform ?? null, parent: group.parent ?? null, prospects: 0, qualified: 0, quoted: 0, customers: 0, sales: 0, contractedCents: 0, collectedCents: access.money ? 0 : null, spendCents: null, currency: null, costPerLeadCents: null, costPerCustomerCents: null, roas: null, buyers: new Set() };
        rows.set(group.key, current);
      }
      return current;
    };
    for (const item of spendRows ?? []) {
      const current = row(item);
      current.spendCents = (current.spendCents ?? 0) + item.cents;
      current.currency = item.currency;
    }
    for (const item of prospects) {
      const group = keyOfPlace(item);
      if (!group) continue;
      const current = row(group);
      current.prospects += 1;
      if (item.person.qualifiedAt !== null) current.qualified += 1;
      if (quotedContacts.has(item.person.id)) current.quoted += 1;
    }
    for (const item of deals) {
      const group = keyOfPlace(item);
      if (!group) continue;
      const current = row(group);
      current.sales += 1;
      if (item.row.contactId) current.buyers.add(item.row.contactId);
      current.contractedCents += pesosOf(item.row);
    }
    if (access.money) for (const item of payments) {
      const group = keyOfPlace(item);
      if (group) { const current = row(group); current.collectedCents = (current.collectedCents ?? 0) + pesosOf(item.row); }
    }
    return [...rows.values()].map(({ buyers, ...current }) => {
      const spent = current.spendCents;
      return {
        ...current, customers: buyers.size,
        costPerLeadCents: spent !== null && current.prospects > 0 ? Math.round(spent / current.prospects) : null,
        costPerCustomerCents: spent !== null && buyers.size > 0 ? Math.round(spent / buyers.size) : null,
        roas: spent !== null && spent > 0 && current.currency === "MXN" && current.collectedCents !== null ? Math.round((current.collectedCents / spent) * 100) / 100 : null,
      };
    }).sort((a, b) => b.contractedCents - a.contractedCents || (b.collectedCents ?? 0) - (a.collectedCents ?? 0) || b.sales - a.sales || b.prospects - a.prospects || (b.spendCents ?? 0) - (a.spendCents ?? 0) || a.name.localeCompare(b.name, "es"));
  };

  const byCampaign = table((item) => ({ key: item.place.key, name: item.place.name, platform: item.place.platform }), spend ?? undefined);
  const byAd = table((item) => (item.place.adKey ? { key: `${item.place.platform}:${item.place.adKey}`, name: item.place.adName ?? item.place.adKey, platform: item.place.platform, parent: [item.place.name, item.place.adSet].filter(Boolean).join(" › ") } : null));
  const bySource = table((item) => (item.person ? { key: item.person.source ?? NO_SOURCE, name: item.person.source ?? NO_SOURCE } : { key: NO_CLIENT, name: NO_CLIENT }));
  const advisorKey = (person: TracePerson | undefined) => (!person ? { key: NO_CLIENT, name: NO_CLIENT } : { key: person.advisorId ?? "sin-asesor", name: person.advisor ?? "Sin asesor" });
  const byAdvisor = table((item) => advisorKey(item.person)).map((row) => ({
    ...row,
    medianDays: median(deals.filter((item) => item.person && advisorKey(item.person).key === row.key).map((item) => Math.max(0, (item.row.at - item.person!.createdAt) / DAY))),
  }));

  const steps: { key: TraceIndicator; at: (person: TracePerson) => number | null }[] = [
    { key: "prospectos", at: (person) => person.createdAt },
    { key: "conversaciones", at: (person) => person.conversationAt },
    { key: "oportunidades", at: (person) => person.opportunityAt },
    { key: "calificados", at: (person) => person.qualifiedAt },
    { key: "cotizados", at: (person) => quotedContacts.get(person.id) ?? null },
    { key: "clientes", at: (person) => firstDeal.get(person.id) ?? null },
    ...(access.money ? [{ key: "cobros" as const, at: (person: TracePerson) => firstPayment.get(person.id) ?? null }] : []),
  ];
  const funnel = steps.map((step, index) => {
    const reached = prospects.map((item) => [item.person.createdAt, step.at(item.person)] as const).filter((pair): pair is readonly [number, number] => pair[1] !== null);
    return { key: step.key, label: step.key === "cobros" ? "Con cobro" : TRACE_INDICATORS[step.key], count: reached.length, medianDays: index === 0 ? null : median(reached.map(([start, at]) => Math.max(0, (at - start) / DAY))) };
  });
  const reached = (key: TraceIndicator) => funnel.find((step) => step.key === key)?.count ?? 0;
  const coverage: Record<Evidence, number> = { confirmada: 0, parcial: 0, desconocida: 0 };
  for (const item of prospects) coverage[item.place.evidence] += 1;

  // Los costos se calculan solo con las campañas que sí reportan inversión.
  const paid = byCampaign.filter((row) => (row.spendCents ?? 0) > 0);
  const sum = (rows: TraceRow[], value: (row: TraceRow) => number | null) => rows.reduce((total, row) => total + (value(row) ?? 0), 0);
  const spendCents = spend && (currency || currencies.length === 0) && spend.length ? sum(paid, (row) => row.spendCents) : null;
  const paidProspects = sum(paid, (row) => row.prospects);
  const paidCustomers = sum(paid, (row) => row.customers);
  return {
    totals: {
      prospects: prospects.length, conversations: reached("conversaciones"), opportunities: reached("oportunidades"), qualified: reached("calificados"), quoted: reached("cotizados"),
      customers: new Set(deals.flatMap((item) => (item.row.contactId ? [item.row.contactId] : []))).size, sales: deals.length, salesWithoutAmount: deals.filter((item) => item.row.cents === null).length,
      contractedCents: deals.reduce((total, item) => total + pesosOf(item.row), 0),
      collectedCents: access.money ? payments.reduce((total, item) => total + pesosOf(item.row), 0) : null,
      pendingQuotes: pendingQuotes.length, foreign: deals.filter((item) => item.row.currency !== "MXN").length, foreignPayments: access.money ? payments.filter((item) => (item.row.currency ?? "MXN") !== "MXN").length : 0,
      spendCents, spendCurrency: currency,
      costPerLeadCents: spendCents && paidProspects ? Math.round(spendCents / paidProspects) : null,
      costPerCustomerCents: spendCents && paidCustomers ? Math.round(spendCents / paidCustomers) : null,
      roas: spendCents && currency === "MXN" && access.money ? Math.round((sum(paid, (row) => row.collectedCents) / spendCents) * 100) / 100 : null,
      coverage, orphanSales: deals.filter((item) => !item.row.contactId).length,
      orphanCollectedCents: access.money ? payments.filter((item) => !item.row.contactId).reduce((total, item) => total + pesosOf(item.row), 0) : null,
    },
    funnel, byCampaign, byAd, bySource, byAdvisor,
    options: {
      sources: uniqueSorted(facts.people.map((person) => person.source ?? NO_SOURCE)),
      campaigns: buildOptions(facts, range, filter),
      clients: facts.people.filter((person) => selection.allDeals.some((deal) => deal.contactId === person.id)).map((person) => ({ id: person.id, name: person.name })).sort((a, b) => a.name.localeCompare(b.name, "es")).slice(0, 300),
      products: uniqueSorted(facts.people.flatMap((person) => person.products)).slice(0, 300),
      projects: facts.projects.map((row) => ({ id: row.id, name: row.name })).sort((a, b) => a.name.localeCompare(b.name, "es")).slice(0, 300),
    },
  };
}

function buildOptions(facts: TraceFacts, range: TraceRange, filter: TraceFilter): { key: string; name: string }[] {
  const all = selectTrace(facts, range, { model: filter.model });
  const found = new Map<string, string>();
  for (const item of [...all.prospects, ...all.deals, ...all.payments]) found.set(item.place.key, item.place.name);
  for (const row of facts.spend) found.set(`${row.platform}:${row.externalId}`, row.name);
  return [...found].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/**
 * Los registros detrás de un número. `group` elige un renglón de una de las
 * tablas; con `cohort` son los prospectos del período que llegaron a ese paso
 * del embudo, no lo que se vendió o cobró en esas fechas.
 */
export function traceRecords(facts: TraceFacts, range: TraceRange, filter: TraceFilter, indicator: TraceIndicator, group?: { ad?: string; source?: string; advisor?: string; cohort?: boolean }): TraceRecord[] {
  const selection: Selection = selectTrace(facts, range, filter);
  const fits = (item: { person: TracePerson | undefined; place: Place }) => (!group?.ad || `${item.place.platform}:${item.place.adKey}` === group.ad)
    && (!group?.source || (item.person ? item.person.source ?? NO_SOURCE : NO_CLIENT) === group.source)
    && (!group?.advisor || (item.person ? item.person.advisorId ?? "sin-asesor" : NO_CLIENT) === group.advisor);
  const recent = (rows: TraceRecord[]) => rows.sort((a, b) => b.at - a.at);
  const money = (item: { row: { id: string; contactId: string | null; cents: number | null }; person: TracePerson | undefined; place: Place }, at: number, label: string, currency: string, href: string | null): TraceRecord => ({
    id: item.row.id, title: item.person?.name ?? NO_CLIENT, detail: label, at, cents: item.row.cents, currency, campaign: item.place.name, evidence: item.place.evidence, href,
  });
  if (indicator === "ventas") return recent(selection.deals.filter(fits).map((item) => money(item, item.row.at, item.row.label, item.row.currency, item.row.href)));
  if (indicator === "cobros" && !group?.cohort) return recent(selection.payments.filter(fits).map((item) => money(item, item.row.at, item.row.label, item.row.currency ?? "MXN", item.person ? `/contacts?contact=${item.person.id}` : "/balance")));
  if (indicator === "cotizaciones") return recent(selection.pendingQuotes.filter(fits).map((item) => money(item, item.row.createdAt, `Cotización ${item.row.number}`, item.row.currency, `/quotes?q=${encodeURIComponent(item.row.number)}`)));
  const quoted = new Set(facts.quotes.filter((quote) => quote.status !== "draft").map((quote) => quote.contactId));
  const sold = new Set(selection.allDeals.map((deal) => deal.contactId));
  const paid = new Set(facts.payments.map((payment) => payment.contactId));
  const person = ({ person: row, place }: { person: TracePerson; place: Place }): TraceRecord => ({
    id: row.id, title: row.name, detail: [row.source ?? NO_SOURCE, row.advisor ?? "Sin asesor"].join(", "), at: row.createdAt, cents: null, currency: "MXN", campaign: place.name, evidence: place.evidence, href: `/contacts?contact=${row.id}`,
  });
  if (indicator === "clientes" && !group?.cohort) {
    // La lista de clientes sale de las ventas del período, igual que su número.
    const seen = new Map<string, TraceRecord>();
    for (const item of selection.deals.filter(fits)) if (item.person && !seen.has(item.person.id)) seen.set(item.person.id, person({ person: item.person, place: item.place }));
    return recent([...seen.values()]);
  }
  const reached: Partial<Record<TraceIndicator, (row: TracePerson) => boolean>> = {
    prospectos: () => true, conversaciones: (row) => row.conversationAt !== null, oportunidades: (row) => row.opportunityAt !== null, calificados: (row) => row.qualifiedAt !== null,
    cotizados: (row) => quoted.has(row.id), clientes: (row) => sold.has(row.id), cobros: (row) => paid.has(row.id),
  };
  return recent(selection.prospects.filter((item) => fits(item) && reached[indicator]!(item.person)).map(person));
}

/** Rentabilidad: cada proyecto con las mismas cuentas que su propia pantalla. */
export function projectRows(projects: TraceProject[]): TraceProjectRow[] {
  const uses = new Map<string, number>();
  for (const project of projects) for (const quote of project.quotes) uses.set(quote.id, (uses.get(quote.id) ?? 0) + 1);
  return projects.map((project) => {
    const total = (rows: { cents: number }[]) => rows.reduce((sum, row) => sum + row.cents, 0);
    const finance = projectFinance({ agreedCents: total(project.quotes), collectedCents: total(project.payments), expenseCents: project.expenseCents, minutes: project.minutes, budgetMinutes: project.budgetMinutes, hourlyCostCents: project.hourlyCostCents, budgetCents: project.budgetCents });
    return {
      id: project.id, name: project.name, client: project.client ?? NO_CLIENT, service: project.service ?? "Sin servicio", status: project.status, advisor: project.advisor, progress: project.progress, tasks: project.tasks, tasksDone: project.tasksDone, startAt: project.startAt, endAt: project.endAt,
      contractedCents: finance.agreedCents, collectedCents: finance.collectedCents, pendingCents: Math.max(0, finance.agreedCents - finance.collectedCents), expenseCents: finance.expenseCents, laborCents: finance.laborCents,
      costCents: finance.costCents, estimatedCostCents: finance.estimatedCostCents, budgetCents: finance.budgetCents, availableCents: finance.availableCents, profitCents: finance.profitCents, marginPercent: finance.marginPercent,
      minutes: project.minutes, budgetMinutes: project.budgetMinutes, sharedQuotes: project.quotes.filter((quote) => uses.get(quote.id)! > 1).length,
    };
  });
}

/** Suma por cliente o servicio. Una cotización o un cobro ligado a dos proyectos se cuenta una sola vez. */
export function profitBy(projects: TraceProject[], name: (project: TraceProject) => string): TraceProfitGroup[] {
  const costs = new Map(projectRows(projects).map((row) => [row.id, row.estimatedCostCents]));
  const groups = new Map<string, TraceProject[]>();
  for (const project of projects) groups.set(name(project), [...(groups.get(name(project)) ?? []), project]);
  const distinct = (rows: { id: string; cents: number }[]) => [...new Map(rows.map((row) => [row.id, row.cents])).values()].reduce((sum, cents) => sum + cents, 0);
  return [...groups].map(([group, items]) => {
    const contractedCents = distinct(items.flatMap((item) => item.quotes));
    const collectedCents = distinct(items.flatMap((item) => item.payments));
    const costCents = items.reduce((sum, item) => sum + (costs.get(item.id) ?? 0), 0);
    const income = Math.max(contractedCents, collectedCents);
    const profitCents = income > 0 ? income - costCents : null;
    return { name: group, projects: items.length, contractedCents, collectedCents, costCents, profitCents, marginPercent: profitCents === null ? null : Math.round((profitCents / income) * 1000) / 10 };
  }).sort((a, b) => (b.profitCents ?? -Infinity) - (a.profitCents ?? -Infinity) || a.name.localeCompare(b.name, "es"));
}

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const count = (value: number, one: string, many: string) => `${value.toLocaleString("en-US")} ${value === 1 ? one : many}`;

/** Lo que conviene mirar. Cada aviso dice el dato que lo provoca. */
export function traceAlerts(report: TraceReport, previous: TraceReport | null, projects: TraceProjectRow[], access: { money: boolean }): TraceAlert[] {
  const alerts: TraceAlert[] = [];
  for (const row of report.byCampaign) {
    if (!row.spendCents) continue;
    const spent = `${money(row.spendCents)} ${row.currency}`;
    if (row.prospects === 0 && row.sales === 0) alerts.push({ tone: "warning", title: `${row.name} gastó sin traer prospectos`, detail: `Invirtió ${spent} en el período y ningún contacto quedó ligado a ella.`, campaign: row.key });
    else if (row.sales === 0 && row.prospects >= 5) alerts.push({ tone: "warning", title: `${row.name} trae prospectos, pero todavía no ventas`, detail: `${count(row.prospects, "prospecto", "prospectos")} con ${spent} de inversión.`, indicator: "prospectos", campaign: row.key });
  }
  const best = report.byCampaign.filter((row) => row.roas !== null && row.roas > 0).sort((a, b) => b.roas! - a.roas!)[0];
  if (best) alerts.push({ tone: "success", title: `${best.name} es la campaña con mejor retorno`, detail: `Se cobraron ${money(best.collectedCents ?? 0)} con ${money(best.spendCents ?? 0)} de inversión: ${best.roas} pesos por cada peso.`, indicator: "ventas", campaign: best.key });
  if (report.totals.pendingQuotes > 0) alerts.push({ tone: "info", title: `${count(report.totals.pendingQuotes, "cotización enviada espera", "cotizaciones enviadas esperan")} respuesta`, detail: "Se enviaron en el período y el cliente no las ha aceptado ni rechazado.", indicator: "cotizaciones" });
  if (previous) {
    for (const [label, now, before, indicator] of [["Los prospectos", report.totals.prospects, previous.totals.prospects, "prospectos"], ["Las ventas", report.totals.sales, previous.totals.sales, "ventas"]] as const) {
      const change = before >= 4 ? Math.round(((now - before) / before) * 100) : 0;
      if (Math.abs(change) >= 25) alerts.push({ tone: change > 0 ? "success" : "danger", title: `${label} ${change > 0 ? "subieron" : "bajaron"} ${Math.abs(change)}%`, detail: `Fueron ${now} contra ${before} del período anterior de igual duración.`, indicator });
    }
  }
  const { prospects, coverage, orphanSales, orphanCollectedCents } = report.totals;
  if (prospects >= 5 && coverage.desconocida / prospects > 0.5) alerts.push({ tone: "info", title: "No se sabe qué campaña trajo a la mayoría de los prospectos", detail: `${coverage.desconocida} de ${prospects} llegaron sin datos de campaña. Los costos y el retorno solo cuentan a los demás.`, indicator: "prospectos", campaign: NO_CAMPAIGN });
  if (orphanSales > 0) alerts.push({ tone: "warning", title: `${count(orphanSales, "venta no dice", "ventas no dicen")} de qué cliente es`, detail: "Sin cliente no se puede saber de qué campaña vino.", indicator: "ventas", campaign: NO_CAMPAIGN });
  if (orphanCollectedCents) alerts.push({ tone: "warning", title: `${money(orphanCollectedCents)} cobrados sin cliente`, detail: "Ese dinero cuenta en el total, pero no en ninguna campaña.", indicator: "cobros", campaign: NO_CAMPAIGN });
  if (access.money) for (const project of projects) {
    if (project.profitCents !== null && project.profitCents < 0) alerts.push({ tone: "danger", title: `${project.name} va a pérdida`, detail: `Le faltan ${money(-project.profitCents)} para cubrir su costo estimado.` });
    else if (project.availableCents !== null && project.availableCents < 0) alerts.push({ tone: "danger", title: `${project.name} se pasó de su presupuesto`, detail: `Lleva ${money(-project.availableCents)} de más.` });
  }
  const order = { danger: 0, warning: 1, success: 2, info: 3 };
  return alerts.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, 12);
}
