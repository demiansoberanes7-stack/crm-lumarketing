import { z } from "zod";

/**
 * Salud del cliente. Solo mide lo que el CRM ya guarda de cualquier negocio (mensajes,
 * notas, citas, tareas): nadie tiene que capturar nada aparte.
 */
export const HEALTH_FACTORS = {
  respuesta: { label: "Tiempo de respuesta", weight: 25, how: "Cuánto tardan en contestarle cuando escribe, en los últimos 90 días." },
  actividad: { label: "Actividad reciente", weight: 25, how: "Días desde el último mensaje, nota, cita, tarea, cotización o pago." },
  constancia: { label: "Constancia", weight: 20, how: "Días con movimiento en los últimos 90, según hace cuánto está registrado." },
  seguimientos: { label: "Seguimientos cumplidos", weight: 20, how: "Citas y tareas cumplidas contra las vencidas o canceladas, en 180 días." },
  interes: { label: "Interés del cliente", weight: 10, how: "Días desde que el cliente escribió por última vez." },
} as const;
export type HealthFactor = keyof typeof HEALTH_FACTORS;
export const FACTOR_KEYS = Object.keys(HEALTH_FACTORS) as HealthFactor[];

const percent = z.number().int().min(0).max(100);
export const healthConfigSchema = z.object({
  weights: z.object({ respuesta: percent, actividad: percent, constancia: percent, seguimientos: percent, interes: percent }).strict(),
  healthy: percent, stable: percent, watch: percent,
}).strict()
  .refine((value) => FACTOR_KEYS.reduce((sum, key) => sum + value.weights[key], 0) === 100, "Los pesos deben sumar 100.")
  .refine((value) => value.healthy > value.stable && value.stable > value.watch && value.watch > 0, "Cada nivel debe empezar más arriba que el siguiente.");
export type HealthConfig = z.infer<typeof healthConfigSchema>;
export const DEFAULT_HEALTH: HealthConfig = {
  weights: Object.fromEntries(FACTOR_KEYS.map((key) => [key, HEALTH_FACTORS[key].weight])) as HealthConfig["weights"],
  healthy: 80, stable: 60, watch: 40,
};

export const BANDS = { saludable: "Saludable", estable: "Estable", observacion: "En observación", riesgo: "En riesgo" } as const;
export type Band = keyof typeof BANDS;
export const bandOf = (score: number, config: HealthConfig): Band =>
  score >= config.healthy ? "saludable" : score >= config.stable ? "estable" : score >= config.watch ? "observacion" : "riesgo";

/** Lo que se sabe del cliente. `null` es «no hay dato», que no es lo mismo que cero. */
export type HealthFacts = {
  /** Minutos que suele esperar una respuesta. `null` = no ha escrito. */
  replyMinutes: number | null;
  quietDays: number;
  activeDays: number;
  /** Desde que está registrado. */
  ageDays: number;
  done: number;
  missed: number;
  /** Desde su último mensaje. `null` = nunca ha escrito. */
  clientQuietDays: number | null;
};

const clamp = (value: number) => Math.round(Math.max(0, Math.min(100, value)));
const HOUR = 60;
/** Cien hasta `full` días y de ahí baja parejo hasta cero en `empty`. */
const fades = (days: number, full: number, empty: number) => (days <= full ? 100 : clamp(100 - ((days - full) / (empty - full)) * 100));

export function factorScores(facts: HealthFacts): Record<HealthFactor, number | null> {
  const { replyMinutes, quietDays, activeDays, ageDays, done, missed, clientQuietDays } = facts;
  // Seis días con movimiento en 90 es uno cada quince. A quien lleva menos tiempo se le pide lo que le toca.
  const expected = Math.max(1, Math.min(6, ageDays / 15));
  return {
    respuesta: replyMinutes === null ? null
      : replyMinutes <= 15 ? 100 : replyMinutes <= HOUR ? 85 : replyMinutes <= 4 * HOUR ? 70 : replyMinutes <= 12 * HOUR ? 50 : replyMinutes <= 24 * HOUR ? 35 : replyMinutes <= 72 * HOUR ? 15 : 0,
    actividad: fades(quietDays, 7, 90),
    constancia: clamp((activeDays / expected) * 100),
    seguimientos: done + missed === 0 ? null : clamp((done / (done + missed)) * 100),
    interes: clientQuietDays === null ? null : fades(clientQuietDays, 7, 90),
  };
}

/**
 * Promedio de los factores con dato, repartiendo entre ellos el peso de los que
 * faltan: a quien solo se atiende por teléfono no le baja no tener chat.
 */
export function healthScore(scores: Record<HealthFactor, number | null>, config: HealthConfig): number | null {
  const known = FACTOR_KEYS.filter((key) => scores[key] !== null && config.weights[key] > 0);
  const weight = known.reduce((sum, key) => sum + config.weights[key], 0);
  if (weight === 0) return null;
  return Math.round(known.reduce((sum, key) => sum + scores[key]! * config.weights[key], 0) / weight);
}

const ADVICE: Record<HealthFactor, string> = {
  respuesta: "Está esperando mucho por una respuesta. Contéstale antes.",
  actividad: "Lleva tiempo sin movimiento. Llámale o escríbele.",
  constancia: "Hay poco contacto con él. Agenda un seguimiento.",
  seguimientos: "Hay citas o tareas sin cumplir. Ponlas al día.",
  interes: "Hace tiempo que no escribe. Pregúntale si sigue interesado.",
};
/** El factor que más puntos le quita, con lo que conviene hacer. */
export function healthAdvice(scores: Record<HealthFactor, number | null>, config: HealthConfig): string | null {
  const worst = FACTOR_KEYS.filter((key) => scores[key] !== null && scores[key]! < 60)
    .sort((a, b) => (100 - scores[b]!) * config.weights[b] - (100 - scores[a]!) * config.weights[a])[0];
  return worst ? ADVICE[worst] : null;
}
