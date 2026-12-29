import { z } from "zod";
import { CREDITS, OPERATIONS, QUESTION_IDS, TIMELINES, type QuestionId, type QuestionSettings } from "@/lib/lead-questions";
import { SUBMISSION_KINDS } from "@/lib/property-submission";
import { normalizeText } from "@/lib/search";
import { addDaysISO, dayIsoInTz, WEEKDAYS, weekdayKeyOf, zonedWallClockToUtc } from "@/lib/time/slots";
import type { PriorityValue } from "@/lib/types";

/**
 * Reparto de prospectos: qué se configura y cómo se elige a la persona. Sin
 * base de datos ni reloj propio, para poder explicar y probar cada decisión.
 */
export const MEASURES = ["carga", "seguimiento", "respuesta", "atendidos", "conversion", "operaciones", "tareas", "uso"] as const;
export type Measure = (typeof MEASURES)[number];
export const MEASURE_LABELS: Record<Measure, { label: string; help: string }> = {
  carga: { label: "Carga de trabajo", help: "Más puntos a quien tiene menos prospectos abiertos." },
  seguimiento: { label: "Seguimiento", help: "Prospectos abiertos con actividad en los últimos 7 días." },
  respuesta: { label: "Rapidez de respuesta", help: "Tiempo entre recibir el prospecto y la primera atención." },
  atendidos: { label: "Prospectos atendidos", help: "De los recibidos en 90 días, cuántos tuvieron atención." },
  conversion: { label: "Conversión", help: "De los recibidos en 90 días, cuántos cerraron." },
  operaciones: { label: "Operaciones cerradas", help: "Cierres de los últimos 90 días, comparados con el equipo." },
  tareas: { label: "Tareas cumplidas", help: "Tareas con fecha de los últimos 90 días que están terminadas." },
  uso: { label: "Uso útil del CRM", help: "Días hábiles con al menos una acción guardada, no el tiempo conectado." },
};

export const SPECIALTIES = [...SUBMISSION_KINDS, ...OPERATIONS, ...CREDITS.filter((credit) => credit !== "Otro")] as const;
export const PUBLIC_FIELDS = ["photo", "phone", "whatsapp", "email", "bio", "specialties", "zones", "hours"] as const;
export type PublicField = (typeof PUBLIC_FIELDS)[number];
export const PUBLIC_FIELD_LABELS: Record<PublicField, string> = {
  photo: "Fotografía", phone: "Teléfono", whatsapp: "WhatsApp", email: "Correo", bio: "Descripción", specialties: "Especialidades", zones: "Zonas", hours: "Horario",
};

const names = (max: number) => z.array(z.string().trim().min(1).max(60)).max(max).default([]);
/** Lo que cada quien puede cambiar de sí mismo; el resto lo decide administración. */
export const advisorOwnSchema = z.object({
  available: z.boolean().default(true),
  zones: names(20),
  specialties: z.array(z.enum(SPECIALTIES)).max(SPECIALTIES.length).default([]),
  hours: z.string().trim().max(120).default(""),
});
export const advisorRulesSchema = advisorOwnSchema.extend({
  participates: z.boolean().default(false),
  /** Prospectos abiertos a la vez; null = sin tope. */
  capacity: z.number().int().min(1).max(5000).nullable().default(null),
  /** Sale en la página pública. */
  visible: z.boolean().default(false),
});
export type AdvisorRules = z.output<typeof advisorRulesSchema>;

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const priority = z.enum(["", "alta", "media", "baja"]);
const question = (on: boolean, required = false) => z.object({ on: z.boolean(), required: z.boolean() }).default({ on, required });
const questionsSchema = z.object({
  operacion: question(true, true), tipo: question(true), presupuesto: question(true, true), zona: question(true, true), recamaras: question(true),
  pago: question(true), credito: question(true), plazo: question(true, true), disponibilidad: question(false),
} satisfies Record<QuestionId, unknown>);
const weight = (value: number) => z.number().int().min(0).max(100).default(value);
const flag = (value: boolean) => z.boolean().default(value);

/** `prefault({})`: cada parte que falte toma sus valores de fábrica y un guardado viejo sigue sirviendo. */
export const distributionSchema = z.object({
  enabled: flag(false),
  mode: z.enum(["equitativo", "rendimiento"]).default("equitativo"),
  origins: z.object({ formularios: flag(true), web: flag(true), chats: flag(false) }).prefault({}),
  matchProfile: flag(true),
  weights: z.object({ carga: weight(25), seguimiento: weight(20), respuesta: weight(15), atendidos: weight(10), conversion: weight(10), operaciones: weight(5), tareas: weight(5), uso: weight(10) } satisfies Record<Measure, unknown>).prefault({}),
  reassign: z.object({ enabled: flag(false), minutes: z.number().int().min(15).max(10_080).default(120) }).prefault({}),
  schedule: z.object({ days: z.array(z.enum(WEEKDAYS as [string, ...string[]])).min(1).default(["mon", "tue", "wed", "thu", "fri", "sat"]), start: clock.default("09:00"), end: clock.default("19:00") })
    .prefault({}).refine((value) => value.start < value.end, "La hora de cierre debe ser después de la de apertura."),
  advisors: z.record(z.string().max(255), advisorRulesSchema).default({}),
  priority: z.object({ enabled: flag(false), byTimeline: z.object({ "Este mes": priority.default("alta"), "En 1 a 3 meses": priority.default("media"), "En 3 a 6 meses": priority.default("baja"), "Solo estoy viendo": priority.default("baja") }).prefault({}), needsPayment: flag(false) }).prefault({}),
  page: z.object({
    enabled: flag(false), chooseAdvisor: flag(true),
    /** Pregunta aparte si acepta ver anuncios: sin eso nadie entra a un público de Meta. */
    adsConsent: flag(false),
    fields: z.object({ photo: flag(true), phone: flag(false), whatsapp: flag(true), email: flag(false), bio: flag(true), specialties: flag(true), zones: flag(true), hours: flag(true) } satisfies Record<PublicField, unknown>).prefault({}),
    questions: questionsSchema.prefault({}),
  }).prefault({}),
});
export type Distribution = z.output<typeof distributionSchema>;

export const DEFAULT_ADVISOR: AdvisorRules = advisorRulesSchema.parse({});
/** Una configuración ilegible se comporta como apagada; nunca reparte con reglas a medias. */
export function readDistribution(raw: unknown): Distribution {
  const parsed = distributionSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : distributionSchema.parse({});
}
export const QUESTIONS_OFF: QuestionSettings = Object.fromEntries(QUESTION_IDS.map((id) => [id, { on: false, required: false }])) as QuestionSettings;

export type AdvisorMetrics = {
  /** Prospectos abiertos a su nombre. */
  active: number;
  received: number;
  followUpPct: number | null;
  responseMinutes: number | null;
  attendedPct: number | null;
  conversionPct: number | null;
  won: number;
  taskPct: number | null;
  usePct: number | null;
  /** ISO de la última vez que recibió uno. */
  lastAssignedAt: string | null;
};
export const EMPTY_METRICS: AdvisorMetrics = { active: 0, received: 0, followUpPct: null, responseMinutes: null, attendedPct: null, conversionPct: null, won: 0, taskPct: null, usePct: null, lastAssignedAt: null };

export type Candidate = { userId: string; rules: AdvisorRules; metrics: AdvisorMetrics };
export type LeadProfile = { zone?: string | null; traits?: (string | null | undefined)[] };

/** Sin datos todavía vale la mitad: alguien nuevo no queda castigado ni premiado. */
const NO_DATA = 0.5;
const DAY_MINUTES = 24 * 60;
const pct = (value: number | null) => (value === null ? NO_DATA : Math.min(1, Math.max(0, value / 100)));

/** Cada medida de 0 a 1. `group` son las personas entre las que se compara. */
export function measureScores({ rules, metrics }: Candidate, group: Candidate[]): Record<Measure, number> {
  const busiest = Math.max(0, ...group.map((item) => item.metrics.active));
  const mostWon = Math.max(0, ...group.map((item) => item.metrics.won));
  const limit = rules.capacity ?? busiest;
  return {
    carga: limit === 0 ? 1 : Math.max(0, 1 - metrics.active / limit),
    seguimiento: pct(metrics.followUpPct),
    respuesta: metrics.responseMinutes === null ? NO_DATA : 1 - Math.min(metrics.responseMinutes, DAY_MINUTES) / DAY_MINUTES,
    atendidos: pct(metrics.attendedPct),
    conversion: pct(metrics.conversionPct),
    operaciones: mostWon === 0 ? NO_DATA : metrics.won / mostWon,
    tareas: pct(metrics.taskPct),
    uso: pct(metrics.usePct),
  };
}

/** Promedio según los pesos, de 0 a 100. Con todos los pesos en cero, nadie destaca. */
export function advisorScore(candidate: Candidate, group: Candidate[], weights: Record<Measure, number>): number {
  const scores = measureScores(candidate, group);
  const total = MEASURES.reduce((sum, measure) => sum + weights[measure], 0);
  if (total === 0) return 0;
  return Math.round((MEASURES.reduce((sum, measure) => sum + scores[measure] * weights[measure], 0) / total) * 1000) / 10;
}

/** Cuántas cosas del prospecto coinciden con lo que atiende la persona. */
export function profileMatches(rules: AdvisorRules, lead: LeadProfile): number {
  const zone = normalizeText(lead.zone ?? "").trim();
  const inZone = zone.length > 2 && rules.zones.some((item) => {
    const own = normalizeText(item).trim();
    return own.length > 2 && (zone.includes(own) || own.includes(zone));
  });
  const wanted = (lead.traits ?? []).filter(Boolean).map((item) => normalizeText(item!));
  return Number(inZone) + rules.specialties.filter((item) => wanted.includes(normalizeText(item))).length;
}

export const canReceive = ({ rules, metrics }: Candidate) => rules.participates && rules.available && (rules.capacity === null || metrics.active < rules.capacity);

/** A quién le toca, o null si nadie puede recibir. */
export function chooseAdvisor(config: Pick<Distribution, "mode" | "weights" | "matchProfile">, people: Candidate[], lead: LeadProfile = {}, exclude: string[] = []): string | null {
  let group = people.filter((person) => canReceive(person) && !exclude.includes(person.userId));
  if (config.matchProfile) {
    const matches = new Map(group.map((person) => [person.userId, profileMatches(person.rules, lead)]));
    const best = Math.max(0, ...matches.values());
    if (best > 0) group = group.filter((person) => matches.get(person.userId) === best);
  }
  const scores = new Map(group.map((person) => [person.userId, config.mode === "rendimiento" ? advisorScore(person, group, config.weights) : 0]));
  // A igualdad, quien lleva más tiempo sin recibir; quien nunca ha recibido va primero.
  const [next] = [...group].sort((a, b) =>
    scores.get(b.userId)! - scores.get(a.userId)!
    || (a.metrics.lastAssignedAt ?? "").localeCompare(b.metrics.lastAssignedAt ?? "")
    || a.metrics.active - b.metrics.active
    || a.userId.localeCompare(b.userId));
  return next?.userId ?? null;
}

/** Minutos de atención entre dos momentos: lo que pasa con el negocio cerrado no cuenta como descuido. */
export function openMinutes(from: Date, to: Date, schedule: Distribution["schedule"], timezone: string): number {
  let total = 0;
  const last = dayIsoInTz(to, timezone);
  for (let day = dayIsoInTz(from, timezone), guard = 0; day <= last && guard < 90; day = addDaysISO(day, 1), guard++) {
    if (!schedule.days.includes(weekdayKeyOf(day, timezone)!)) continue;
    const opens = zonedWallClockToUtc(day, schedule.start, timezone)!.getTime();
    const closes = zonedWallClockToUtc(day, schedule.end, timezone)!.getTime();
    total += Math.max(0, Math.min(closes, to.getTime()) - Math.max(opens, from.getTime()));
  }
  return Math.floor(total / 60_000);
}

/** Solo la regla que escribió el negocio; sin ella, o sin respuesta, no se decide nada. */
export function rulePriority(config: Distribution["priority"], timeline: string | undefined, payment: string | undefined): PriorityValue | null {
  if (!config.enabled || !timeline || !(TIMELINES as readonly string[]).includes(timeline)) return null;
  const value = config.byTimeline[timeline as (typeof TIMELINES)[number]];
  if (value === "alta" && config.needsPayment && !["De contado", "Con crédito"].includes(payment ?? "")) return "media";
  return value || null;
}

export const ASSIGNMENT_REASONS: Record<string, string> = {
  auto: "Reparto automático",
  auto_reassign: "Sin atención a tiempo",
  public_choice: "Lo eligió el cliente",
  landing_link: "Llegó por su enlace",
  creation: "Alta manual",
  assignment: "Asignación manual",
  reassignment: "Cambio manual",
  manual: "Asignación manual",
};
