import { z } from "zod";

/**
 * Catálogo del centro de notificaciones (specs/025). Lo comparten el servidor y
 * las pantallas: un evento, un módulo o un campo que no esté aquí no se puede
 * usar en una regla.
 */
export const SCOPES = ["empresa", "plataforma"] as const;
export type Scope = (typeof SCOPES)[number];

/** De menor a mayor: el orden se usa para comparar. */
export const PRIORITIES = ["informativa", "baja", "media", "alta", "critica"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = {
  informativa: "Informativa",
  baja: "Baja",
  media: "Media",
  alta: "Alta",
  critica: "Crítica",
};
export const priorityRank = (priority: Priority): number => PRIORITIES.indexOf(priority);

export const MODULES = {
  prospectos: "Prospectos y clientes",
  bandeja: "Bandeja",
  inventario: "Inventario",
  insumos: "Insumos",
  cotizaciones: "Cotizaciones y contratos",
  proyectos: "Proyectos",
  tareas: "Tareas",
  recordatorios: "Recordatorios",
  finanzas: "Crédito y Balance",
  calendario: "Calendario",
  marketing: "Envíos masivos",
  publicaciones: "ADS",
  equipo: "Equipo",
  ia: "IA y automatización",
  conexiones: "Conexiones",
  sistema: "Sistema",
} as const;
export type ModuleKey = keyof typeof MODULES;

export type FieldType = "number" | "money" | "text" | "option";
export type EventField = { label: string; type: FieldType; options?: Record<string, string> };

export type EventDefinition = {
  label: string;
  module: ModuleKey;
  category: "negocio" | "aplicacion";
  scope: Scope;
  priority: Priority;
  /** Datos del evento que una regla puede comparar. */
  fields: Record<string, EventField>;
  /** Evento por tiempo: el CRM lo revisa cada minuto con el plazo de cada regla. Los que nacen en 0 avisan al momento. */
  threshold?: { label: string; defaultMinutes: number };
};

const LEAD_PRIORITY: EventField = { label: "Prioridad del prospecto", type: "text" };
const amount: EventField = { label: "Monto", type: "money" };

export const EVENTS = {
  "saas.due_soon": { label: "Un negocio de tu instancia está por vencer", module: "sistema", category: "negocio", scope: "plataforma", priority: "media", fields: {}, threshold: { label: "Minutos antes de vencer", defaultMinutes: 4320 } },
  "saas.overdue": { label: "Un negocio de tu instancia venció", module: "sistema", category: "negocio", scope: "plataforma", priority: "alta", fields: {}, threshold: { label: "Minutos después de vencer", defaultMinutes: 1 } },
  "supply.low": { label: "Un insumo se está terminando", module: "insumos", category: "negocio", scope: "empresa", priority: "alta", fields: { quedan: { label: "Cantidad que queda", type: "number" } }, threshold: { label: "Minutos después de llegar al mínimo", defaultMinutes: 0 } },
  "supply.out": { label: "Un insumo se terminó", module: "insumos", category: "negocio", scope: "empresa", priority: "alta", fields: {}, threshold: { label: "Minutos después de terminarse", defaultMinutes: 0 } },
  "production.created": { label: "Se registró una elaboración", module: "insumos", category: "negocio", scope: "empresa", priority: "informativa", fields: { pieces: { label: "Piezas", type: "number" } }, threshold: { label: "Minutos después", defaultMinutes: 0 } },
  "branch.product_out": { label: "Un producto se agotó en una sucursal", module: "inventario", category: "negocio", scope: "empresa", priority: "media", fields: {}, threshold: { label: "Minutos después de agotarse", defaultMinutes: 0 } },
  "offer.created": { label: "Oferta nueva por una propiedad", module: "inventario", category: "negocio", scope: "empresa", priority: "alta", fields: {}, threshold: { label: "Minutos después", defaultMinutes: 0 } },
  "contact.customer": { label: "Cliente nuevo", module: "prospectos", category: "negocio", scope: "empresa", priority: "informativa", fields: {}, threshold: { label: "Minutos después", defaultMinutes: 0 } },
  "contact.birthday": { label: "Cumpleaños de un cliente", module: "prospectos", category: "negocio", scope: "empresa", priority: "baja", fields: {}, threshold: { label: "Minutos antes del día", defaultMinutes: 480 } },
  "email.received": { label: "Correo nuevo en el buzón", module: "bandeja", category: "negocio", scope: "empresa", priority: "baja", fields: {}, threshold: { label: "Minutos sin leerlo", defaultMinutes: 0 } },
  "comment.created": { label: "Comentario nuevo en tus páginas", module: "bandeja", category: "negocio", scope: "empresa", priority: "baja", fields: {}, threshold: { label: "Minutos sin contestarlo", defaultMinutes: 0 } },
  "review.created": { label: "Reseña nueva en Google", module: "bandeja", category: "negocio", scope: "empresa", priority: "media", fields: { rating: { label: "Estrellas", type: "number" } }, threshold: { label: "Minutos después", defaultMinutes: 0 } },
  "contract.created": { label: "Contrato guardado", module: "cotizaciones", category: "negocio", scope: "empresa", priority: "informativa", fields: {}, threshold: { label: "Minutos después", defaultMinutes: 0 } },
  "charge.due_soon": { label: "Cobro por vencer", module: "finanzas", category: "negocio", scope: "empresa", priority: "media", fields: { pendiente: { ...amount, label: "Saldo pendiente" } }, threshold: { label: "Minutos antes de vencer", defaultMinutes: 4320 } },
  "debt.due_soon": { label: "Pago de una deuda próximo", module: "finanzas", category: "negocio", scope: "empresa", priority: "alta", fields: {}, threshold: { label: "Minutos antes del pago", defaultMinutes: 4320 } },
  "rent.ending": { label: "Un contrato de renta está por terminar", module: "finanzas", category: "negocio", scope: "empresa", priority: "media", fields: {}, threshold: { label: "Minutos antes de terminar", defaultMinutes: 43200 } },
  "task.completed": { label: "Tarea terminada", module: "tareas", category: "negocio", scope: "empresa", priority: "informativa", fields: {}, threshold: { label: "Minutos después", defaultMinutes: 0 } },
  "project.due_soon": { label: "Entrega de un proyecto próxima", module: "proyectos", category: "negocio", scope: "empresa", priority: "media", fields: {}, threshold: { label: "Minutos antes de la entrega", defaultMinutes: 4320 } },
  "survey.answered": { label: "Un cliente contestó la encuesta de entrega", module: "proyectos", category: "negocio", scope: "empresa", priority: "media", fields: { overall: { label: "Calificación", type: "number" } }, threshold: { label: "Minutos después", defaultMinutes: 0 } },
  "project.client_note": { label: "Un cliente dejó una nota en su proyecto", module: "proyectos", category: "negocio", scope: "empresa", priority: "media", fields: {}, threshold: { label: "Minutos después", defaultMinutes: 0 } },
  "team.login": { label: "Alguien entró al CRM", module: "equipo", category: "negocio", scope: "empresa", priority: "informativa", fields: {}, threshold: { label: "Minutos después", defaultMinutes: 0 } },
  "backup.failed": { label: "Falló un respaldo", module: "sistema", category: "aplicacion", scope: "plataforma", priority: "critica", fields: {}, threshold: { label: "Minutos después", defaultMinutes: 0 } },
  "advisor.applied": { label: "Alguien quiere ser asesor", module: "equipo", category: "negocio", scope: "empresa", priority: "alta", fields: {} },
  "property.submitted": { label: "Propiedad por aprobar", module: "inventario", category: "negocio", scope: "empresa", priority: "alta", fields: {} },
  "contact.assigned": { label: "Contacto asignado a un asesor", module: "prospectos", category: "negocio", scope: "empresa", priority: "media", fields: {} },
  "contact.request": { label: "Un contacto que ya tiene asesor pidió atención", module: "prospectos", category: "negocio", scope: "empresa", priority: "alta", fields: {} },
  "lead.created": { label: "Prospecto nuevo", module: "prospectos", category: "negocio", scope: "empresa", priority: "media", fields: {} },
  "lead.priority_changed": { label: "Cambió la prioridad de un prospecto", module: "prospectos", category: "negocio", scope: "empresa", priority: "baja", fields: { to: LEAD_PRIORITY } },
  "lead.amount_changed": { label: "Cambió el monto de un prospecto", module: "prospectos", category: "negocio", scope: "empresa", priority: "baja", fields: { to: { ...amount, label: "Monto nuevo" } } },
  "lead.stage_changed": { label: "Un prospecto cambió de etapa", module: "prospectos", category: "negocio", scope: "empresa", priority: "informativa", fields: { toStageName: { label: "Etapa nueva", type: "text" } } },
  "lead.won": { label: "Prospecto ganado", module: "prospectos", category: "negocio", scope: "empresa", priority: "informativa", fields: {} },
  "lead.lost": { label: "Prospecto perdido", module: "prospectos", category: "negocio", scope: "empresa", priority: "baja", fields: { lossReason: { label: "Motivo", type: "text" } } },
  "contact.at_risk": { label: "Un cliente cayó en riesgo", module: "prospectos", category: "negocio", scope: "empresa", priority: "media", fields: { score: { label: "Calificación", type: "number" } } },
  "lead.stale": { label: "Prospecto sin seguimiento", module: "prospectos", category: "negocio", scope: "empresa", priority: "media", fields: {}, threshold: { label: "Minutos sin movimiento", defaultMinutes: 3 * 1440 } },
  "conversation.message": { label: "Mensaje nuevo de un cliente", module: "bandeja", category: "negocio", scope: "empresa", priority: "baja", fields: { channel: { label: "Canal", type: "text" } }, threshold: { label: "Minutos sin leerlo", defaultMinutes: 0 } },
  "conversation.unanswered": { label: "Cliente sin respuesta", module: "bandeja", category: "negocio", scope: "empresa", priority: "alta", fields: { channel: { label: "Canal", type: "text" } }, threshold: { label: "Minutos sin respuesta", defaultMinutes: 15 } },
  "conversation.handoff": { label: "Markitos pide una persona", module: "bandeja", category: "negocio", scope: "empresa", priority: "alta", fields: { reason: { label: "Motivo", type: "option", options: { cliente: "Lo pidió el cliente", modelo: "Lo decidió la IA", error: "Falló la IA", ventana: "Se cerró la ventana de 24 horas" } } } },
  "message.failed": { label: "Un mensaje no se pudo enviar", module: "bandeja", category: "negocio", scope: "empresa", priority: "alta", fields: {} },
  "quote.created": { label: "Cotización nueva", module: "cotizaciones", category: "negocio", scope: "empresa", priority: "informativa", fields: {} },
  "quote.sent": { label: "Cotización enviada", module: "cotizaciones", category: "negocio", scope: "empresa", priority: "informativa", fields: { total: amount } },
  "quote.accepted": { label: "Cotización aceptada", module: "cotizaciones", category: "negocio", scope: "empresa", priority: "media", fields: { total: amount } },
  "quote.rejected": { label: "Cotización rechazada", module: "cotizaciones", category: "negocio", scope: "empresa", priority: "media", fields: { total: amount } },
  "quote.expiring": { label: "Cotización por vencer", module: "cotizaciones", category: "negocio", scope: "empresa", priority: "media", fields: { total: amount }, threshold: { label: "Minutos antes de vencer", defaultMinutes: 3 * 1440 } },
  "quote.expired": { label: "Cotización vencida", module: "cotizaciones", category: "negocio", scope: "empresa", priority: "media", fields: { total: amount }, threshold: { label: "Minutos después de vencer", defaultMinutes: 60 } },
  "payment.created": { label: "Pago recibido", module: "finanzas", category: "negocio", scope: "empresa", priority: "informativa", fields: { monto: amount } },
  "expense.created": { label: "Gasto registrado", module: "finanzas", category: "negocio", scope: "empresa", priority: "informativa", fields: { monto: amount } },
  "charge.overdue": { label: "Cobro atrasado", module: "finanzas", category: "negocio", scope: "empresa", priority: "media", fields: { pendiente: { ...amount, label: "Saldo pendiente" } }, threshold: { label: "Minutos de atraso", defaultMinutes: 480 } },
  "task.assigned": { label: "Tarea asignada", module: "tareas", category: "negocio", scope: "empresa", priority: "media", fields: {} },
  "task.due_soon": { label: "Tarea por vencer", module: "tareas", category: "negocio", scope: "empresa", priority: "media", fields: {}, threshold: { label: "Minutos antes de vencer", defaultMinutes: 1440 } },
  "task.overdue": { label: "Tarea vencida", module: "tareas", category: "negocio", scope: "empresa", priority: "media", fields: {}, threshold: { label: "Minutos de atraso", defaultMinutes: 480 } },
  "task.unresolved": { label: "Tarea con horario sin resultado", module: "tareas", category: "negocio", scope: "empresa", priority: "alta", fields: {}, threshold: { label: "Minutos después de su horario", defaultMinutes: 15 } },
  "reminder.due": { label: "Recordatorio", module: "recordatorios", category: "negocio", scope: "empresa", priority: "alta", fields: {} },
  "project.created": { label: "Proyecto nuevo", module: "proyectos", category: "negocio", scope: "empresa", priority: "informativa", fields: {} },
  "project.stage_changed": { label: "Un proyecto cambió de etapa", module: "proyectos", category: "negocio", scope: "empresa", priority: "informativa", fields: { toStageName: { label: "Etapa nueva", type: "text" } } },
  "project.finished": { label: "Proyecto terminado", module: "proyectos", category: "negocio", scope: "empresa", priority: "informativa", fields: {} },
  "project.late": { label: "Proyecto atrasado", module: "proyectos", category: "negocio", scope: "empresa", priority: "media", fields: {}, threshold: { label: "Minutos de atraso", defaultMinutes: 480 } },
  "booking.soon": { label: "Cita próxima", module: "calendario", category: "negocio", scope: "empresa", priority: "alta", fields: {}, threshold: { label: "Minutos antes de la cita", defaultMinutes: 30 } },
  "booking.unresolved": { label: "Cita sin resultado", module: "calendario", category: "negocio", scope: "empresa", priority: "alta", fields: {}, threshold: { label: "Minutos después de la hora de la cita", defaultMinutes: 15 } },
  "booking.created": { label: "Cita nueva", module: "calendario", category: "negocio", scope: "empresa", priority: "media", fields: {} },
  "booking.updated": { label: "Cita modificada", module: "calendario", category: "negocio", scope: "empresa", priority: "media", fields: {} },
  "campaign.finished": { label: "Terminó un envío masivo", module: "marketing", category: "negocio", scope: "empresa", priority: "informativa", fields: {}, threshold: { label: "Minutos después de terminar", defaultMinutes: 0 } },
  "campaign.failed": { label: "Un envío masivo tuvo errores", module: "marketing", category: "negocio", scope: "empresa", priority: "alta", fields: { failed: { label: "Mensajes con error", type: "number" } }, threshold: { label: "Minutos después de terminar", defaultMinutes: 0 } },
  "post.failed": { label: "Una publicación no salió", module: "publicaciones", category: "negocio", scope: "empresa", priority: "alta", fields: { channel: { label: "Red", type: "text" } } },
  "team.joined": { label: "Persona nueva en el equipo", module: "equipo", category: "negocio", scope: "empresa", priority: "media", fields: {}, threshold: { label: "Minutos después del alta", defaultMinutes: 0 } },
  "automation.failed": { label: "Una automatización falló", module: "ia", category: "aplicacion", scope: "empresa", priority: "alta", fields: {} },
  "ai.failed": { label: "La IA no pudo responder", module: "ia", category: "aplicacion", scope: "empresa", priority: "alta", fields: {} },
  "conversion.synced": { label: "Meta recibió una conversión", module: "conexiones", category: "aplicacion", scope: "empresa", priority: "informativa", fields: { event: { label: "Conversión", type: "text" } } },
  "conversion.failed": { label: "Meta no aceptó una conversión", module: "conexiones", category: "aplicacion", scope: "empresa", priority: "media", fields: { event: { label: "Conversión", type: "text" } } },
  "connection.failed": { label: "Falló una conexión", module: "conexiones", category: "aplicacion", scope: "empresa", priority: "alta", fields: { source: { label: "Servicio", type: "text" } } },
  "webhook.failed": { label: "No se pudo procesar o entregar un webhook", module: "conexiones", category: "aplicacion", scope: "empresa", priority: "alta", fields: {} },
  "system.error": { label: "Error interno del CRM", module: "sistema", category: "aplicacion", scope: "plataforma", priority: "alta", fields: { operation: { label: "Ruta", type: "text" }, errorCode: { label: "Código", type: "text" } } },
  "provider.down": { label: "Un servicio externo dejó de responder", module: "conexiones", category: "aplicacion", scope: "plataforma", priority: "alta", fields: { provider: { label: "Servicio", type: "text" }, reason: { label: "Motivo", type: "text" } } },
  "provider.recovered": { label: "Un servicio externo se recuperó", module: "conexiones", category: "aplicacion", scope: "plataforma", priority: "informativa", fields: { provider: { label: "Servicio", type: "text" }, minutes: { label: "Minutos sin servicio", type: "number" } } },
  "system.worker_stopped": { label: "Una tarea interna se detuvo", module: "sistema", category: "aplicacion", scope: "plataforma", priority: "alta", fields: { worker: { label: "Tarea", type: "text" } } },
} as const satisfies Record<string, EventDefinition>;

export type EventType = keyof typeof EVENTS;
export const EVENT_TYPES = Object.keys(EVENTS) as EventType[];
export const isEventType = (value: string): value is EventType => Object.hasOwn(EVENTS, value);
export const eventDefinition = (type: EventType): EventDefinition => EVENTS[type];

export const OPERATORS = { eq: "es igual a", ne: "es distinto de", gt: "es mayor que", gte: "es mayor o igual que", lt: "es menor que", lte: "es menor o igual que" } as const;
export type Operator = keyof typeof OPERATORS;
/** Un texto solo se compara por igualdad. */
export const operatorsFor = (type: FieldType): Operator[] =>
  type === "number" || type === "money" ? ["eq", "ne", "gt", "gte", "lt", "lte"] : ["eq", "ne"];

const hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Usa una hora como 09:00");
export const scheduleSchema = z
  .object({ days: z.array(z.number().int().min(0).max(6)).min(1, "Elige al menos un día").max(7), from: hour, to: hour })
  .refine((value) => value.from < value.to, "La hora de inicio debe ser anterior a la de fin");
/** Días 0 (domingo) a 6 y horas locales del negocio. */
export type NotificationSchedule = z.infer<typeof scheduleSchema>;

export const conditionSchema = z.object({
  field: z.string().min(1).max(40),
  operator: z.enum(["eq", "ne", "gt", "gte", "lt", "lte"]),
  value: z.union([z.string().trim().min(1, "Escribe un valor").max(120), z.number().finite()]),
});
export type RuleCondition = z.infer<typeof conditionSchema>;

export const recipientsSchema = z
  .object({
    /** El asesor, la persona asignada o quien creó el registro. */
    responsible: z.boolean().default(false),
    admins: z.boolean().default(false),
    groupIds: z.array(z.string().max(255)).max(20).default([]),
    userIds: z.array(z.string().max(255)).max(50).default([]),
  })
  .refine((value) => value.responsible || value.admins || value.groupIds.length > 0 || value.userIds.length > 0, "Elige al menos un destinatario");
export type RuleRecipients = z.infer<typeof recipientsSchema>;

/** La campana siempre lo guarda; estos son además de ella. */
export const RULE_CHANNELS = ["email", "push"] as const;
export type RuleChannel = (typeof RULE_CHANNELS)[number];

const minutes = (max: number, min = 1) => z.number().int().min(min).max(max);
/** Texto propio de un aviso; vacío = el que trae el CRM. */
const ownText = (max: number) => z.string().trim().max(max).nullish().transform((value) => value || null);
/** Lo que se puede poner dentro del texto. */
export const TEXT_FIELDS = { "{nombre}": "Nombre", "{detalle}": "Detalle" } as const;
export const fillText = (text: string, subject: { label: string; detail?: string | null }) =>
  text.replaceAll("{nombre}", subject.label).replaceAll("{detalle}", (subject.detail ?? "").replace(/\.$/, "")).replace(/\s+/g, " ").trim();
export const ruleSchema = z
  .object({
    name: z.string().trim().min(3, "Escribe un nombre").max(120),
    description: z.string().trim().max(500).nullish().transform((value) => value || null),
    eventType: z.string().refine(isEventType, "Evento desconocido").transform((value) => value as EventType),
    match: z.enum(["all", "any"]).default("all"),
    conditions: z.array(conditionSchema).max(8).default([]),
    thresholdMinutes: minutes(43_200, 0).nullish().transform((value) => value ?? null),
    minCount: z.number().int().min(1).max(1000).default(1),
    windowMinutes: minutes(1440).nullish().transform((value) => value ?? null),
    priority: z.enum(PRIORITIES),
    recipients: recipientsSchema,
    titleText: ownText(120),
    bodyText: ownText(300),
    schedule: scheduleSchema.nullish().transform((value) => value ?? null),
    channels: z.array(z.enum(RULE_CHANNELS)).max(2).default([...RULE_CHANNELS]),
    cooldownMinutes: z.number().int().min(0).max(10_080).default(30),
    maxPerDay: z.number().int().min(1).max(200).default(20),
    active: z.boolean().default(true),
  })
  .superRefine((rule, ctx) => {
    if (!isEventType(rule.eventType)) return;
    const event = eventDefinition(rule.eventType);
    for (const [index, condition] of rule.conditions.entries()) {
      const field = event.fields[condition.field];
      const issue = (message: string) => ctx.addIssue({ code: "custom", path: ["conditions", index], message });
      if (!field) { issue("Ese dato no existe en el evento elegido"); continue; }
      if (!operatorsFor(field.type).includes(condition.operator)) issue("Ese dato solo se compara con igual o distinto");
      const numeric = field.type === "number" || field.type === "money";
      if (numeric !== (typeof condition.value === "number")) issue(numeric ? "Escribe un número" : "Escribe un texto");
      if (field.options && !Object.hasOwn(field.options, String(condition.value))) issue("Elige una opción de la lista");
    }
    if (rule.minCount > 1 && !rule.windowMinutes) ctx.addIssue({ code: "custom", path: ["windowMinutes"], message: "Indica en cuántos minutos deben repetirse" });
    if (event.threshold && !rule.thresholdMinutes && !(rule.thresholdMinutes === 0 && event.threshold.defaultMinutes === 0)) ctx.addIssue({ code: "custom", path: ["thresholdMinutes"], message: "Indica el plazo" });
    if (!event.threshold && rule.thresholdMinutes) ctx.addIssue({ code: "custom", path: ["thresholdMinutes"], message: "Este evento no usa plazo" });
  });
export type RuleInput = z.infer<typeof ruleSchema>;

export const preferenceSchema = z.object({
  minPriority: z.enum(PRIORITIES),
  mutedModules: z.array(z.enum(Object.keys(MODULES) as [ModuleKey, ...ModuleKey[]])).max(20),
  schedule: scheduleSchema.nullable(),
  mutedEvents: z.array(z.string().refine(isEventType, "Evento desconocido").transform((value) => value as EventType)).max(200).default([]),
  /** null = la hora del negocio. */
  timezone: z.string().max(64).refine((zone) => { try { new Intl.DateTimeFormat("es", { timeZone: zone }); return true; } catch { return false; } }, "Zona horaria desconocida").nullable().default(null),
});
export type NotificationPreferences = z.infer<typeof preferenceSchema>;
export const DEFAULT_PREFERENCES: NotificationPreferences = { minPriority: "informativa", mutedModules: [], schedule: null, mutedEvents: [], timezone: null };

/** Grupos que trae el CRM. «Administradores» se llena solo con los roles. */
export const SYSTEM_GROUPS = {
  ventas: "Ventas",
  operaciones: "Operaciones",
  soporte: "Soporte",
  desarrollo: "Desarrollo",
  finanzas: "Finanzas",
  supervision: "Supervisión",
} as const;

export const DELIVERY_STATUS_LABELS = {
  PENDING: "En espera",
  PROCESSING: "Enviando",
  SENT: "Entregado",
  RETRYING: "Reintentando",
  FAILED: "Falló",
  CANCELLED: "Cancelado",
} as const;
export type DeliveryStatus = keyof typeof DELIVERY_STATUS_LABELS;
