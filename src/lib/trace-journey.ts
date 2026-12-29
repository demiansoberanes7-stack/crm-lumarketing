import type { Evidence } from "@/lib/attribution";

export type JourneyStep = {
  id: string; at: string;
  kind: "llegada" | "conversacion" | "etapa" | "cita" | "cotizacion" | "venta" | "cobro" | "proyecto" | "tarea" | "gasto" | "envio";
  title: string; detail: string | null; cents: number | null; currency: string | null; href: string | null;
};
export type JourneyTouch = { label: string; at: string; campaign: string; ad: string | null; adSet: string | null; source: string | null; evidence: Evidence; ids: { label: string; value: string }[] };
export type JourneyResponse = {
  /** Primer contacto, último, campaña que lo trajo y campaña del cierre. */
  touches: JourneyTouch[]; touchCount: number;
  steps: JourneyStep[];
  totals: { contractedCents: number; collectedCents: number | null; projects: number };
  /** Otras fichas confirmadas como la misma persona. */
  same: { id: string; name: string }[];
};
