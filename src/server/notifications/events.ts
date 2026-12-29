import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { eventDefinition, type EventType, type Priority } from "@/lib/notifications/catalog";
import { currentActorUserId, currentDiagnosticCorrelationId } from "@/server/diagnostics/context";
import { safeDiagnosticText } from "@/server/diagnostics/redact";
import { notificationsEnabled } from "./flag";

export type EventInput = {
  organizationId: string;
  type: EventType;
  subject?: { type: string; id: string } | null;
  data?: Record<string, unknown>;
  /** Por defecto, quien hizo la petición en curso. */
  actorUserId?: string | null;
  severity?: Priority;
  dedupeKey?: string;
  ruleId?: string;
  /** Quién lo originó: crm (por defecto), meta, google o web. */
  source?: string;
  /** Cuándo pasó en su origen, si no fue ahora. */
  occurredAt?: Date;
};

/**
 * Solo pasan los datos declarados en el catálogo: así ningún evento puede
 * guardar por descuido el texto de un mensaje, una clave o un dato personal.
 */
export function eventData(type: EventType, input: Record<string, unknown> = {}) {
  const result: Record<string, string | number | boolean | null> = {};
  for (const key of Object.keys(eventDefinition(type).fields)) {
    const value = input[key];
    if (typeof value === "number" && Number.isFinite(value)) result[key] = value;
    else if (typeof value === "string" && value) result[key] = safeDiagnosticText(value, 120);
  }
  return result;
}

/** Fila lista para insertar. */
export function eventRow(input: EventInput, now = new Date()): typeof schema.appEvent.$inferInsert {
  const definition = eventDefinition(input.type);
  return {
    id: newId("appEvent"),
    organizationId: input.organizationId,
    scope: definition.scope,
    type: input.type,
    category: definition.category,
    severity: input.severity ?? definition.priority,
    sensitivity: definition.scope === "plataforma" ? "restringida" : "normal",
    subjectType: input.subject?.type ?? null,
    subjectId: input.subject?.id.slice(0, 255) ?? null,
    actorUserId: input.actorUserId === undefined ? currentActorUserId() ?? null : input.actorUserId,
    ruleId: input.ruleId ?? null,
    data: eventData(input.type, input.data),
    correlationId: currentDiagnosticCorrelationId() ?? null,
    dedupeKey: input.dedupeKey?.slice(0, 255) ?? null,
    source: input.source ?? "crm",
    occurredAt: input.occurredAt ?? now,
    runAt: now,
    createdAt: now,
  };
}

/**
 * Registra un evento DESPUÉS de que el cambio quedó guardado. Nunca lanza: un
 * aviso que no se pudo registrar jamás debe romper la operación que lo causó.
 */
export async function recordEvent(input: EventInput): Promise<void> {
  if (!notificationsEnabled()) return;
  try {
    let organizationId = input.organizationId;
    if (eventDefinition(input.type).scope === "plataforma") {
      const { primaryInstance } = await import("@/server/auth/on-signup");
      const primary = await primaryInstance();
      if (!primary) return;
      organizationId = primary.organizationId;
    }
    await getDb().insert(schema.appEvent).values(eventRow({ ...input, organizationId })).onConflictDoNothing();
    const { kickNotifications } = await import("./worker");
    kickNotifications();
  } catch (error) {
    // Sin `recordDiagnostic`: con la base caída se llamarían uno al otro.
    console.error(`[avisos] no se pudo registrar ${input.type}:`, error instanceof Error ? error.message : error);
  }
}

/** Avisa al momento de algo que ya quedó guardado; ver `scanSoon` en worker.ts. */
export function notifySoon(organizationId: string, type: EventType): void {
  if (!notificationsEnabled()) return;
  void import("./worker").then(({ scanSoon, messageArrived }) => type === "conversation.message" ? messageArrived(organizationId) : scanSoon(organizationId, type)).catch(() => undefined);
}

type Payload = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" && value ? value : null);
const subjectOf = (type: string, id: unknown) => (text(id) ? { type, id: text(id)! } : null);

/**
 * El CRM ya publica sus cambios por `publishWebhook`; aquí se aprovecha ese
 * mismo punto en lugar de sembrar un segundo sistema de eventos.
 */
export function eventFromWebhook(event: string, payload: Payload): Pick<EventInput, "type" | "subject" | "data" | "actorUserId"> | null {
  switch (event) {
    case "lead.created":
    case "lead.stage_changed":
    case "lead.amount_changed":
    case "lead.priority_changed":
      return { type: event, subject: subjectOf("contact", payload.contactId), data: payload };
    case "quote.created":
    case "quote.sent":
    case "quote.accepted":
    case "quote.rejected":
      return { type: event, subject: subjectOf("quote", payload.quoteId) };
    case "payment.created":
      return { type: event, subject: subjectOf("payment", payload.paymentId), data: payload };
    case "expense.created":
      return { type: event, subject: subjectOf("expense", payload.expenseId), data: payload };
    case "booking.created":
    case "booking.updated":
      return { type: event, subject: subjectOf("booking", payload.bookingId) };
    case "project.created":
    case "project.stage_changed":
      return {
        type: event,
        subject: subjectOf("project", payload.projectId),
        data: payload,
        ...(text(payload.actorUserId) ? { actorUserId: text(payload.actorUserId) } : {}),
      };
    default:
      return null;
  }
}

export function recordWebhookEvent(organizationId: string, event: string, payload: Payload): void {
  if (!notificationsEnabled()) return;
  const mapped = eventFromWebhook(event, payload);
  if (mapped?.subject) void recordEvent({ organizationId, ...mapped });
}

/** «GET /api/contacts/ct_abc123» → «GET /api/contacts/:id»: un error por ruta, no por registro. */
export function routePattern(operation: string): string {
  return operation.replace(/\/(?:[a-z]{2,6}_[A-Za-z0-9_-]{6,}|[0-9a-f-]{20,}|\d+)(?=\/|$)/g, "/:id");
}

const CONNECTION_CODES = new Set([
  "connection_failed", "subscription_failed", "email_sync_failed", "tasks_sync_failed",
  "bookings_sync_failed", "google_calendar_import_failed",
]);

/** Los fallos que el CRM ya diagnostica, vistos como eventos. */
export function eventFromDiagnostic(input: {
  source: string;
  code: string;
  errorCode?: string;
  metadata: Record<string, string | number | boolean>;
}): Pick<EventInput, "type" | "subject" | "data"> | null {
  const { source, code, metadata } = input;
  if (source === "lab") return null;
  const conversation = subjectOf("conversation", metadata.conversationId);
  if (CONNECTION_CODES.has(code)) return { type: "connection.failed", subject: { type: "connection", id: source }, data: { source } };
  if (code === "ai_failed") return { type: "ai.failed", subject: conversation };
  // Con conversación ya lo registra el propio envío (`persistOutbound`); aquí llegan los correos.
  if (code === "send_failed") return conversation ? null : { type: "message.failed", subject: null };
  if (code === "webhook_failed") {
    return { type: "webhook.failed", subject: { type: "webhook", id: String(metadata.webhookId ?? metadata.provider ?? source) } };
  }
  if (code === "api_failed") {
    const operation = routePattern(String(metadata.operation ?? source));
    return { type: "system.error", subject: { type: "route", id: operation }, data: { operation, errorCode: input.errorCode } };
  }
  return null;
}

export function recordDiagnosticEvent(organizationId: string, input: Parameters<typeof eventFromDiagnostic>[0]): void {
  if (!notificationsEnabled()) return;
  const mapped = eventFromDiagnostic(input);
  if (mapped) void recordEvent({ organizationId, actorUserId: null, ...mapped });
}
