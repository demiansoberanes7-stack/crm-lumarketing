import { z } from "zod";
import { parseClock, parseDay } from "@/lib/time/slots";

/**
 * Acción tipada del agente: exactamente UNA por turno (FR-021).
 * El servidor valida cada acción contra sus allowlists (etapas de la org);
 * lo que no valida se degrada, nunca se ejecuta a ciegas.
 */
const baseActions = [
  z.object({ action: z.literal("none") }),
  z.object({ action: z.literal("reply"), text: z.string().min(1) }),
  z.object({
    action: z.literal("update_lead"),
    note: z.string().min(1),
    ficha: z.record(z.string(), z.unknown()).optional(),
    reply: z.string().optional(),
  }),
  z.object({
    action: z.literal("move_stage"),
    stage: z.string().min(1),
    reply: z.string().optional(),
  }),
  z.object({
    action: z.literal("handoff"),
    reason: z.string().optional(),
    farewell: z.string().optional(),
  }),
  z.object({
    action: z.literal("send_quote"),
    /**
     * Una ficha o varias. `item_id` sigue siendo válido porque el modelo ya lo
     * usa y el historial del Laboratorio está lleno de esa forma; `item_ids`
     * existe para el turno en que el cliente pregunta por varios productos de
     * una vez. Sin ella, el agente solo podía mandar UNA ficha por turno y el
     * resto de la pregunta quedaba sin respuesta.
     */
    item_id: z.string().min(1).optional(),
    item_ids: z.array(z.string().min(1)).min(1).max(5).optional(),
    reply: z.string().optional(),
    /** Lo que el cliente contó en el mismo mensaje en que pidió ver opciones. */
    ficha: z.record(z.string(), z.unknown()).optional().catch(undefined),
    /** Cierre que pregunta lo que falta saber, en el idioma del cliente. */
    question: z.string().max(500).optional().catch(undefined),
  }),
  z.object({
    action: z.literal("search_inventory"),
    query: z.string().min(1).max(100),
    reply: z.string().optional(),
  }),
  z.object({
    /** El detalle de la última cotización, cuando el cliente pide aclararla. */
    action: z.literal("quote_details"),
    reply: z.string().optional(),
  }),
  z.object({
    action: z.literal("create_quote"),
    item_id: z.string().min(1).optional(),
    quantity: z.number().int().positive().max(100).optional(),
    items: z
      .array(
        z.object({
          item_id: z.string().min(1),
          quantity: z.number().int().positive().max(100).optional(),
        })
      )
      .min(1)
      .max(10)
      .optional(),
    /**
     * Prende o apaga el IVA solo en esta cotización: porque el cliente lo pidió
     * («sin IVA», «con factura») o porque así lo dicen las instrucciones del
     * negocio. Sin indicarlo vale lo de Ajustes › Cotizaciones.
     */
    iva: z.boolean().optional(),
    reply: z.string().optional(),
  }),
] as const;

/**
 * 015 — Las dos acciones de agenda. Solo se registran si esta instancia tiene
 * la bandera encendida: donde no hay agenda, el modelo ni siquiera puede
 * nombrarlas.
 *
 * `date` y `time` son hora de pared del negocio: el modelo entiende «mañana a
 * las 3» y el motor calcula el instante. `reply` es una introducción opcional,
 * NO la lista de horarios. Solo se reserva lo que el sistema ofreció antes.
 *
 * Al ofrecer, un dato ilegible se ignora (se ofrece algo más general); al
 * reservar se rechaza, para que el modelo lo corrija.
 */
const agendaActions = [
  z.object({
    action: z.literal("offer_slots"),
    date: z.unknown().transform((value) => parseDay(value) ?? undefined).optional(),
    time: z.unknown().transform((value) => parseClock(value) ?? undefined).optional(),
    reply: z.string().optional(),
  }),
  z.object({
    action: z.literal("book_slot"),
    date: z.unknown().transform((value) => parseDay(value)).pipe(z.string("usa YYYY-MM-DD")),
    time: z.unknown().transform((value) => parseClock(value)).pipe(z.string("usa HH:mm de 24 horas")),
    /** Motivo de la cita («Visita a la casa Villa del Sol»): es su título en el calendario. */
    title: z.string().trim().transform((value) => value.slice(0, 200)).nullish().catch(null),
    /** Mover la cita que el cliente ya tiene en vez de crear otra. */
    reschedule: z.boolean().nullish().catch(null),
    reply: z.string().optional(),
  }),
] as const;

export const AgentAction = z.discriminatedUnion("action", [
  ...baseActions,
  ...agendaActions,
]);

/** El esquema que se le exige al modelo en ESTE turno. */
export function agentActionSchema(agenda: boolean) {
  return agenda
    ? AgentAction
    : z.discriminatedUnion("action", [...baseActions]);
}

export type AgentActionType = z.infer<typeof AgentAction>;

/**
 * Resuelve el nombre de etapa devuelto por el modelo contra las etapas reales
 * de la organización (exacto → lower-case). Sin match: degradar a reply/none.
 */
export function resolveStage<Stage extends { id: string; name: string }>(
  requested: string,
  stages: Stage[]
): Stage | null {
  const exact = stages.find((s) => s.name === requested.trim());
  if (exact) return exact;
  const lower = requested.trim().toLowerCase();
  return stages.find((s) => s.name.toLowerCase() === lower) ?? null;
}

/** Degrada una acción que no se pudo ejecutar (FR-021 / contrato ai.md). */
export function degradeAction(action: AgentActionType): AgentActionType {
  if (
    action.action === "move_stage" ||
    action.action === "create_quote" ||
    action.action === "quote_details" ||
    action.action === "search_inventory" ||
    action.action === "offer_slots" ||
    action.action === "book_slot"
  ) {
    return action.reply
      ? { action: "reply", text: action.reply }
      : { action: "none" };
  }
  return action;
}
