/**
 * Captación: de dónde llegan los prospectos y en qué terminan. Cuenta a quienes
 * entraron al CRM en el período; sus citas y cierres cuentan aunque ocurran después.
 */

import type { SocialCounts } from "@/lib/social-posts";

export type AcquisitionGroup = {
  channel: string;
  /** null = no llegó de ninguna campaña registrada. */
  campaign: string | null;
  /** Propiedad por la que preguntó, si quedó en su ficha. */
  property: string | null;
  advisorId: string | null;
  advisor: string;
  prospects: number;
  qualified: number;
  assigned: number;
  /** Una persona del equipo ya le escribió, anotó, movió su etapa o le agendó. */
  followed: number;
  appointments: number;
  won: number;
};

export type CampaignSpend = { name: string; spendCents: number; currency: string };

export type AcquisitionTotals = Pick<AcquisitionGroup, "prospects" | "qualified" | "assigned" | "followed" | "appointments" | "won">;

export type AcquisitionRow = AcquisitionTotals & {
  name: string;
  /** null = no hay inversión registrada con ese nombre: no se inventa un costo. */
  spendCents: number | null;
  costCents: number | null;
  currency: string | null;
};

export type AcquisitionReport = {
  totals: AcquisitionTotals;
  byChannel: AcquisitionRow[];
  byCampaign: AcquisitionRow[];
  byAdvisor: AcquisitionRow[];
  /** Para los filtros: todo lo que hubo en el período. */
  channels: string[];
  campaigns: string[];
  properties: string[];
};

/** Lo que recibe la pantalla. `spend` explica por qué hay costo o por qué falta. */
export type AcquisitionResponse = AcquisitionReport & {
  segments: { id: string; name: string }[];
  /** null = el módulo ADS está apagado o hay un filtro que las publicaciones no tienen. */
  posts: SocialCounts | null;
  /** Con un segmento elegido los prospectos son parciales. */
  spend: "real" | "disconnected" | "error" | "empty" | "hidden";
};

const COUNTS = ["prospects", "qualified", "assigned", "followed", "appointments", "won"] as const;

/** Mismo nombre aunque cambien mayúsculas o espacios. */
export const campaignKey = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("es");

const empty = (): AcquisitionTotals => ({ prospects: 0, qualified: 0, assigned: 0, followed: 0, appointments: 0, won: 0 });

const add = (into: AcquisitionTotals, row: AcquisitionTotals) => { for (const key of COUNTS) into[key] += row[key]; };

function rollup(rows: AcquisitionGroup[], key: (row: AcquisitionGroup) => string, label: (row: AcquisitionGroup) => string): (AcquisitionRow & { key: string })[] {
  const found = new Map<string, AcquisitionRow & { key: string }>();
  for (const row of rows) {
    const id = key(row);
    const current = found.get(id) ?? { key: id, name: label(row), ...empty(), spendCents: null, costCents: null, currency: null };
    add(current, row);
    found.set(id, current);
  }
  return [...found.values()].sort((a, b) => b.prospects - a.prospects || a.name.localeCompare(b.name, "es"));
}

const plain = ({ key: _key, ...row }: AcquisitionRow & { key: string }): AcquisitionRow => row;

/**
 * El costo solo se pone cuando la campaña del prospecto y la de Meta se llaman
 * igual y toda su inversión está en una sola moneda.
 */
export function buildAcquisition(groups: AcquisitionGroup[], spend: CampaignSpend[], filter: { channel?: string; campaign?: string; property?: string; partial?: boolean } = {}): AcquisitionReport {
  const rows = groups.filter((row) => (!filter.channel || row.channel === filter.channel) && (!filter.property || row.property === filter.property)
    && (!filter.campaign || (row.campaign !== null && campaignKey(row.campaign) === campaignKey(filter.campaign))));
  const partial = Boolean(filter.channel || filter.property || filter.partial);
  const totals = empty();
  for (const row of rows) add(totals, row);

  const invested = new Map<string, { cents: number; currencies: Set<string> }>();
  for (const item of spend) {
    const current = invested.get(campaignKey(item.name)) ?? { cents: 0, currencies: new Set<string>() };
    current.cents += item.spendCents;
    current.currencies.add(item.currency);
    invested.set(campaignKey(item.name), current);
  }
  const byCampaign = rollup(rows.filter((row) => row.campaign !== null), (row) => campaignKey(row.campaign!), (row) => row.campaign!).map((row) => {
    const match = invested.get(row.key);
    // Con otro filtro puesto los prospectos son parciales y la inversión no: el costo saldría inflado.
    if (!match || match.currencies.size !== 1 || partial) return plain(row);
    return { ...plain(row), spendCents: match.cents, costCents: row.prospects ? Math.round(match.cents / row.prospects) : null, currency: [...match.currencies][0]! };
  });

  const names = new Map<string, string>();
  for (const row of groups) if (row.campaign !== null && !names.has(campaignKey(row.campaign))) names.set(campaignKey(row.campaign), row.campaign);
  const sorted = (values: Iterable<string>) => [...values].sort((a, b) => a.localeCompare(b, "es"));
  return {
    totals,
    byChannel: rollup(rows, (row) => row.channel, (row) => row.channel).map(plain),
    byCampaign,
    byAdvisor: rollup(rows, (row) => row.advisorId ?? "", (row) => row.advisor).map(plain),
    channels: sorted(new Set(groups.map((row) => row.channel))),
    campaigns: sorted(names.values()),
    properties: sorted(new Set(groups.flatMap((row) => row.property ?? []))),
  };
}

/** «25%», o null cuando no hay de qué sacar el porcentaje. */
export const share = (part: number, whole: number): string | null => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : null);
