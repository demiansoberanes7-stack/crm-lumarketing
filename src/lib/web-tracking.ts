import { z } from "zod";
import { CLICK_KEYS } from "@/lib/attribution";

/** Datos de la dirección, puestos por quien hizo el enlace. Uno raro se ignora: nunca impide pedir atención. */
export const trackingSchema = z.object({
  utm_source: z.string().max(255), utm_medium: z.string().max(255), utm_campaign: z.string().max(255), utm_content: z.string().max(255), utm_term: z.string().max(255),
  click_id: z.string().max(255), click_id_type: z.enum(CLICK_KEYS), path: z.string().max(512),
}).partial().nullish().catch(null);
export type WebTracking = z.output<typeof trackingSchema>;
