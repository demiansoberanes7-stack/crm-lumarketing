import { z } from "zod";
import { SUBMISSION_KINDS } from "@/lib/property-submission";
import { normalizeLeadPhone } from "@/lib/global-channel/lead";
import { formatMoneyCents } from "@/lib/money";
import { CLICK_KEYS } from "@/lib/attribution";
import { normalizeText } from "@/lib/search";

/**
 * Preguntas para quien pide atención en la página pública. El catálogo es fijo
 * para que cada respuesta caiga siempre en la misma clave de la ficha y sirva en
 * Segmentos; el negocio decide cuáles usa y cuáles son obligatorias.
 */
export const OPERATIONS = ["Comprar", "Rentar"] as const;
export const PAYMENTS = ["De contado", "Con crédito", "Aún no lo sé"] as const;
export const CREDITS = ["Infonavit", "FOVISSSTE", "Bancario", "Otro"] as const;
export const TIMELINES = ["Este mes", "En 1 a 3 meses", "En 3 a 6 meses", "Solo estoy viendo"] as const;
export const AVAILABILITY = ["Entre semana por la mañana", "Entre semana por la tarde", "Fin de semana"] as const;
const BEDROOMS = ["1", "2", "3", "4 o más"] as const;

export const QUESTION_IDS = ["operacion", "tipo", "presupuesto", "zona", "recamaras", "pago", "credito", "plazo", "disponibilidad"] as const;
export type QuestionId = (typeof QUESTION_IDS)[number];
export type Answers = Partial<Record<QuestionId, string>>;

export const QUESTIONS: Record<QuestionId, { label: string; key: string; options?: readonly string[]; when?: (answers: Answers) => boolean; note?: string }> = {
  operacion: { label: "¿Quieres comprar o rentar?", key: "operacion", options: OPERATIONS },
  tipo: { label: "¿Qué tipo de propiedad?", key: "tipo_inmueble", options: SUBMISSION_KINDS },
  presupuesto: { label: "¿Cuál es tu presupuesto?", key: "presupuesto" },
  zona: { label: "¿En qué zona?", key: "zona_interes" },
  recamaras: { label: "¿Cuántas recámaras?", key: "recamaras", options: BEDROOMS, when: (a) => a.tipo === "Casa" || a.tipo === "Departamento", note: "Solo si busca casa o departamento" },
  pago: { label: "¿Cómo piensas pagar?", key: "forma_pago", options: PAYMENTS, when: (a) => a.operacion !== "Rentar", note: "No se pregunta a quien va a rentar" },
  credito: { label: "¿Qué crédito usarías?", key: "tipo_credito", options: CREDITS, when: (a) => a.pago === "Con crédito", note: "Solo si va a pagar con crédito" },
  plazo: { label: "¿Para cuándo la necesitas?", key: "plazo", options: TIMELINES },
  disponibilidad: { label: "¿Cuándo te podemos llamar?", key: "disponibilidad", options: AVAILABILITY },
};

export type QuestionSettings = Record<QuestionId, { on: boolean; required: boolean }>;

/** Las preguntas que tocan con lo contestado hasta ahora. */
export function visibleQuestions(settings: QuestionSettings, answers: Answers): QuestionId[] {
  const shown: Answers = {};
  return QUESTION_IDS.filter((id) => {
    if (!settings[id].on) return false;
    const when = QUESTIONS[id].when;
    if (when && !when(shown)) return false;
    // Una respuesta que ya no se ve no puede abrir otra pregunta.
    if (answers[id]) shown[id] = answers[id];
    return true;
  });
}

const text = (max: number) => z.string().trim().max(max).nullish().transform((value) => value || "");
/** Datos de la dirección, puestos por quien hizo el enlace. Uno raro se ignora: nunca impide pedir atención. */
const trackingSchema = z.object({
  utm_source: z.string().max(255), utm_medium: z.string().max(255), utm_campaign: z.string().max(255), utm_content: z.string().max(255), utm_term: z.string().max(255),
  click_id: z.string().max(255), click_id_type: z.enum(CLICK_KEYS), path: z.string().max(512),
}).partial().nullish().catch(null);

export const requestSchema = z.object({
  requestId: z.string().uuid(),
  name: z.string().trim().min(2, "Escribe tu nombre").max(120),
  phone: z.string().trim().max(40).transform(normalizeLeadPhone).refine((digits) => /^\d{11,15}$/.test(digits), "Escribe un teléfono de 10 dígitos"),
  email: z.union([z.literal(""), z.email("Revisa el correo").max(255)]).nullish().transform((value) => value?.toLowerCase() || ""),
  consent: z.literal(true, { error: "Necesitamos tu permiso para contactarte" }),
  /** Permiso aparte y opcional: usar su teléfono y correo para mostrarle anuncios. */
  adsConsent: z.boolean().nullish().transform(Boolean),
  answers: z.partialRecord(z.enum(QUESTION_IDS), text(255)).default({}),
  propertyId: text(255),
  advisor: text(16),
  code: text(16),
  campaign: text(120),
  origin: text(80),
  /** Con qué dirección llegó a la página: UTM e identificador de clic. */
  tracking: trackingSchema,
  website: text(200),
});
export type AttentionRequest = z.output<typeof requestSchema>;

/** Valida contra lo que el negocio pregunta hoy. Devuelve los avisos por pregunta o las respuestas limpias. */
export function checkAnswers(settings: QuestionSettings, raw: Answers): { ok: true; answers: Answers } | { ok: false; fields: Record<string, string> } {
  const answers: Answers = {};
  const fields: Record<string, string> = {};
  for (const id of visibleQuestions(settings, raw)) {
    const value = raw[id]?.trim() ?? "";
    const { options } = QUESTIONS[id];
    if (!value) {
      if (settings[id].required) fields[id] = "Falta esta respuesta";
    } else if (options && !options.includes(value)) fields[id] = "Elige una opción";
    else if (id === "presupuesto") {
      const amount = Number(value.replace(/[$,\s]/g, ""));
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) fields[id] = "Escribe solo la cantidad";
      else answers[id] = formatMoneyCents(Math.round(amount * 100), "MXN") ?? value;
    } else answers[id] = value;
  }
  return Object.keys(fields).length ? { ok: false, fields } : { ok: true, answers };
}

export function answersToFicha(answers: Answers): Record<string, string> {
  return Object.fromEntries(QUESTION_IDS.flatMap((id) => (answers[id] ? [[QUESTIONS[id].key, answers[id]]] : [])));
}

/**
 * Lee como dato lo que alguien contestó en un formulario de Meta, donde el
 * negocio escribe la pregunta a su manera. Solo se guarda lo que se reconoce sin
 * duda; todo lo demás sigue completo en la nota.
 */
const FORM_KEYS: [RegExp, QuestionId][] = [
  [/credito|financiamiento|infonavit|fovissste/, "credito"],
  [/presupuesto|budget|inversion/, "presupuesto"],
  [/zona|colonia|ubicacion|sector/, "zona"],
  [/recamara|habitacion|dormitorio/, "recamaras"],
  [/forma de pago|como (piensas|vas a|deseas|quieres) pagar|metodo de pago/, "pago"],
  [/cuando|plazo|que tan pronto|en cuanto tiempo/, "plazo"],
  [/comprar|rentar|operacion/, "operacion"],
  [/tipo de (propiedad|inmueble|vivienda)|que buscas/, "tipo"],
];
export const plainQuestion = (value: string) => normalizeText(value.replace(/_/g, " ")).replace(/[¿?¡!]/g, "").replace(/\s+/g, " ").trim();

function known(id: QuestionId, value: string): string {
  const plain = plainQuestion(value);
  const match = (list: readonly string[]) => list.find((option) => plain.includes(plainQuestion(option)));
  if (id === "operacion") return /rent/.test(plain) ? "Rentar" : /compr/.test(plain) ? "Comprar" : value;
  if (id === "tipo") return match(SUBMISSION_KINDS) ?? value;
  if (id === "credito") return match(["Infonavit", "FOVISSSTE"]) ?? (/banc|hipotec/.test(plain) ? "Bancario" : value);
  if (id === "pago") return /contado/.test(plain) ? "De contado" : /credito|infonavit|fovissste/.test(plain) ? "Con crédito" : value;
  return value;
}

export function formAnswers(answers: { name: string; values: string[] }[]): Record<string, string> {
  const found: Answers = {};
  for (const answer of answers) {
    const value = answer.values.join(", ").replace(/_/g, " ").trim();
    const question = plainQuestion(answer.name);
    const id = FORM_KEYS.find(([pattern]) => pattern.test(question))?.[1];
    if (!value || !id || found[id]) continue;
    found[id] = known(id, value).slice(0, 255);
  }
  return answersToFicha(found);
}

/** «Entre $1,200,000 y 2 millones» → el primer monto, en centavos. `null` si no hay un número claro. */
export function budgetCents(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value * 100) : null;
  if (typeof value !== "string") return null;
  const match = /(\d[\d,]*(?:\.\d+)?)\s*(millon(?:es)?|mdp|mil|k\b|m\b)?/.exec(normalizeText(value));
  if (!match) return null;
  const base = Number(match[1]!.replace(/,/g, ""));
  const unit = match[2] ?? "";
  const factor = /^(millon|mdp|m$)/.test(unit) ? 1e6 : /^(mil|k)/.test(unit) ? 1e3 : 1;
  return Number.isFinite(base) && base > 0 ? Math.round(base * factor * 100) : null;
}
