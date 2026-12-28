import { z } from "zod";
import { EVENTS, PRIORITIES, isEventType, priorityRank, type EventType, type Priority } from "./catalog";

/** Lo que cada persona elige para su celular. Lo que apague aquí sigue llegando a la campana. */
export const pushPreferenceSchema = z.object({
  mobile: z.boolean(),
  desktop: z.boolean(),
  minPriority: z.enum(PRIORITIES),
  mutedEvents: z.array(z.string().refine(isEventType, "Evento desconocido").transform((value) => value as EventType)).max(Object.keys(EVENTS).length),
  /** ¿Lo crítico puede sonar fuera del horario elegido? */
  urgentAnytime: z.boolean(),
  /** Nombre y datos en la pantalla bloqueada. Apagado, solo dice qué pasó. */
  details: z.boolean().default(true),
}).strict();
export type PushPreferences = z.infer<typeof pushPreferenceSchema>;
/** «Baja» deja fuera lo informativo: un celular que suena por todo termina silenciado. */
export const DEFAULT_PUSH: PushPreferences = { mobile: true, desktop: true, minPriority: "baja", mutedEvents: [], urgentAnytime: true, details: true };

export const wantsPush = (preferences: PushPreferences, event: string, priority: Priority): boolean =>
  (preferences.mobile || preferences.desktop)
  && (priority === "critica" || (priorityRank(priority) >= priorityRank(preferences.minPriority) && !(preferences.mutedEvents as string[]).includes(event)));

export const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}=*$/), auth: z.string().regex(/^[\w-]{16,40}=*$/) }),
  /** El navegador cambió la dirección de este mismo dispositivo. */
  replaces: z.string().url().max(2000).nullish(),
});
export type SubscriptionInput = z.infer<typeof subscriptionSchema>;

export type PushDevice = { id: string; kind: "movil" | "escritorio"; browser: string; system: string; status: "activa" | "vencida"; createdAt: string; lastSeenAt: string; lastAcceptedAt: string | null; lastError: string | null };

/** Solo lo necesario para reconocer el aparato en una lista: nada de versiones ni modelo exacto. */
export function describeDevice(userAgent: string): Pick<PushDevice, "kind" | "browser" | "system"> {
  const ua = userAgent;
  const system = /iPhone|iPod/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : "Otro sistema";
  const browser = /Edg/.test(ua) ? "Edge" : /OPR|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari|AppleWebKit/.test(ua) ? "Safari" : "Otro navegador";
  return { system, browser, kind: ["iPhone", "iPad", "Android"].includes(system) ? "movil" : "escritorio" };
}
