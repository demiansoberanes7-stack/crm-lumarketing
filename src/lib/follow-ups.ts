import { z } from "zod";

/** Segundo y tercer mensaje del asistente cuando el cliente deja de contestar. */
export const MAX_FOLLOW_UPS = 2;
/** WhatsApp, Messenger e Instagram cierran la conversación 24 horas después del último mensaje del cliente. */
export const WINDOW_MINUTES = 24 * 60;
/** Margen para que no salga justo cuando se cierra. */
export const LAST_MINUTE = WINDOW_MINUTES - 15;
/** De noche no se escribe a nadie: sale en la mañana si aún alcanza. */
export const QUIET = { from: 21, to: 8 } as const;

export const followUpSchema = z.object({
  enabled: z.boolean(),
  text: z.string().trim().max(1000),
  /** Desde el mensaje anterior, sin respuesta del cliente. */
  delayMinutes: z.number().int().min(5, "Espera al menos 5 minutos").max(LAST_MINUTE, "Tiene que caber en las 24 horas"),
}).strict().refine((value) => !value.enabled || value.text.length > 0, { path: ["text"], message: "Escribe el mensaje" });
export type FollowUp = z.infer<typeof followUpSchema>;

export const followUpsSchema = z.array(followUpSchema).max(MAX_FOLLOW_UPS).superRefine((list, ctx) => {
  if (list[1]?.enabled && !list[0]?.enabled) ctx.addIssue({ code: "custom", message: "Enciende primero el segundo mensaje" });
  const total = list.filter((item) => item.enabled).reduce((sum, item) => sum + item.delayMinutes, 0);
  if (total > LAST_MINUTE) ctx.addIssue({ code: "custom", message: "Las dos esperas juntas pasan de 24 horas" });
});

export const DEFAULT_FOLLOW_UPS: FollowUp[] = [
  { enabled: false, text: "Hola {nombre}, ¿pudiste revisar la información? Con gusto resuelvo tus dudas.", delayMinutes: 60 },
  { enabled: false, text: "{nombre}, sigo al pendiente por si quieres agendar una cita o recibir más opciones.", delayMinutes: 360 },
];

/** Lo guardado puede estar vacío o a medias: siempre se devuelven los dos. */
export function normalizeFollowUps(value: unknown): FollowUp[] {
  const list = Array.isArray(value) ? value : [];
  return DEFAULT_FOLLOW_UPS.map((fallback, index) => {
    const parsed = followUpSchema.safeParse(list[index]);
    return parsed.success ? parsed.data : fallback;
  });
}

/** Solo el primer nombre, y sin huecos raros cuando no se sabe. */
export function followUpText(text: string, name: string | null | undefined): string {
  const first = name && /\p{L}{2}/u.test(name) && !/\d{4}/.test(name) ? name.trim().split(/\s+/)[0]! : "";
  if (first) return text.replaceAll("{nombre}", first);
  const clean = text.replace(/\s*\{nombre\}\s*(?=[,.!?])/g, "").replace(/\s*\{nombre\}/g, "").replace(/^[\s,.]+/, "");
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/** ¿Cuál toca? `sent`: los que ya salieron desde el último mensaje del cliente. */
export function dueFollowUp(input: { list: FollowUp[]; sent: number; lastInboundAt: Date; lastOutboundAt: Date; now: Date; hour: number }): number | null {
  const next = input.list[input.sent];
  if (!next?.enabled || input.sent >= input.list.length) return null;
  if (input.hour >= QUIET.from || input.hour < QUIET.to) return null;
  const minute = 60_000;
  if (input.now.getTime() - input.lastInboundAt.getTime() > LAST_MINUTE * minute) return null;
  return input.now.getTime() - input.lastOutboundAt.getTime() >= next.delayMinutes * minute ? input.sent : null;
}
