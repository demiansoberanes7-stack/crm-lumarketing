import { z } from "zod";

/** Lo que manda la página pública. Nada identifica a quien visita. */
export const landingHitSchema = z.object({
  kind: z.enum(["vista", "lectura", "whatsapp"]),
  product: z.string().max(255).optional(),
  advisor: z.string().max(16).optional(),
  /** Primera vez en el día desde este navegador; lo sabe el navegador, aquí no se guarda quién es. */
  first: z.boolean().optional(),
  seconds: z.number().int().min(1).max(1800).optional(),
}).strict();
export type LandingHit = z.infer<typeof landingHitSchema>;

export const LANDING_CODE = /^[a-z0-9]{6,16}$/;
/** El mismo destino, conservando de qué asesor es el enlace. */
export function withAdvisor(path: string, code: string | null): string {
  return code ? `${path}${path.includes("?") ? "&" : "?"}a=${code}` : path;
}

/** Lo que se comparte desde la página: la clave solo hace falta si no es la del asesor asignado. */
export function sharedPath(path: string, code: string | null, assigned: string | null | undefined): string {
  return withAdvisor(path, code === assigned ? null : code);
}

export type LandingMetrics = {
  enabled: boolean;
  totals: { visits: number; visitors: number; opened: number; whatsapp: number; averageSeconds: number; rate: number | null };
  byDay: { day: string; visits: number; opened: number; whatsapp: number }[];
  products: { id: string; name: string; views: number; whatsapp: number; averageSeconds: number }[];
  advisors: { name: string; visits: number; opened: number; whatsapp: number }[];
};

/** «45 s», «2 min 5 s». */
export function readingTime(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 60) return `${total} s`;
  const rest = total % 60;
  return `${Math.floor(total / 60)} min${rest ? ` ${rest} s` : ""}`;
}
