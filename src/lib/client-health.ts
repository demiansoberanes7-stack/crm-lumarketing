import { z } from "zod";

/** Salud del cliente: qué se mide, cuánto pesa y desde qué punto preocupa. */
export const HEALTH_FACTORS = {
  interaccion: { label: "Frecuencia de contacto", weight: 20, how: "Días con mensajes en los últimos 90." },
  compras: { label: "Compras y contrataciones", weight: 25, how: "Qué tan reciente es su última compra o pago." },
  seguimientos: { label: "Seguimientos cumplidos", weight: 20, how: "Tareas y citas cumplidas contra las vencidas o canceladas, en 180 días." },
  satisfaccion: { label: "Satisfacción", weight: 20, how: "Encuestas contestadas por el cliente." },
  actividad: { label: "Actividad reciente", weight: 15, how: "Días desde el último mensaje, cita o pago." },
} as const;
export type HealthFactor = keyof typeof HEALTH_FACTORS;
export const FACTOR_KEYS = Object.keys(HEALTH_FACTORS) as HealthFactor[];

const percent = z.number().int().min(0).max(100);
export const healthConfigSchema = z.object({
  weights: z.object({ interaccion: percent, compras: percent, seguimientos: percent, satisfaccion: percent, actividad: percent }).strict(),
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
export type HealthFacts = { contactDays: number | null; purchaseDays: number | null; done: number; missed: number; satisfaction: number | null; quietDays: number | null };

const clamp = (value: number) => Math.round(Math.max(0, Math.min(100, value)));
export function factorScores(facts: HealthFacts): Record<HealthFactor, number | null> {
  const { contactDays, purchaseDays, done, missed, satisfaction, quietDays } = facts;
  return {
    // Doce días con mensajes en 90 es casi uno por semana.
    interaccion: contactDays === null ? null : clamp((contactDays / 12) * 100),
    compras: purchaseDays === null ? null : purchaseDays <= 90 ? 100 : purchaseDays <= 180 ? 75 : purchaseDays <= 365 ? 50 : 20,
    seguimientos: done + missed === 0 ? null : clamp((done / (done + missed)) * 100),
    satisfaccion: satisfaction === null ? null : clamp(((satisfaction - 1) / 4) * 100),
    actividad: quietDays === null ? null : quietDays <= 14 ? 100 : clamp(100 - ((quietDays - 14) / 166) * 100),
  };
}

/** Menos de esto y la cifra diría más de lo que se sabe. */
const MIN_FACTORS = 2;
/**
 * Promedio de los factores con dato, repartiendo entre ellos el peso de los que
 * faltan: no haber contestado una encuesta no baja la calificación.
 */
export function healthScore(scores: Record<HealthFactor, number | null>, config: HealthConfig): number | null {
  const known = FACTOR_KEYS.filter((key) => scores[key] !== null && config.weights[key] > 0);
  const weight = known.reduce((sum, key) => sum + config.weights[key], 0);
  if (known.length < MIN_FACTORS || weight === 0) return null;
  return Math.round(known.reduce((sum, key) => sum + scores[key]! * config.weights[key], 0) / weight);
}

const ADVICE: Record<HealthFactor, string> = {
  interaccion: "Escríbele: casi no han hablado en tres meses.",
  compras: "Ofrécele algo nuevo: su última compra ya tiene tiempo.",
  seguimientos: "Hay pendientes o citas sin cumplir. Ponlos al día antes de venderle.",
  satisfaccion: "Quedó inconforme. Llámale y pregunta qué falló.",
  actividad: "Lleva tiempo sin movimiento. Retoma la conversación.",
};
/** El factor que más puntos le quita, con lo que conviene hacer. */
export function healthAdvice(scores: Record<HealthFactor, number | null>, config: HealthConfig): string | null {
  const worst = FACTOR_KEYS.filter((key) => scores[key] !== null && scores[key]! < 60)
    .sort((a, b) => (100 - scores[b]!) * config.weights[b] - (100 - scores[a]!) * config.weights[a])[0];
  return worst ? ADVICE[worst] : null;
}
