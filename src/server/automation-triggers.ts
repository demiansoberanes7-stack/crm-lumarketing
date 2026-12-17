import type { BusinessEvent, BusinessEventType } from "@/lib/events/business";
import {
  runFlowsForContactCreated,
  runFlowsForMessage,
  runFlowsForNewLead,
  runFlowsForStageChange,
} from "@/server/automation-flows/service";

/**
 * Registro de disparadores del motor de automatizaciones.
 *
 * Prompt 38: los cuatro tipos del catálogo de eventos de negocio se registran
 * aquí contra el motor existente. Este archivo NO ejecuta efectos: declara la
 * correspondencia y expone un dispatcher idempotente y tenant-scoped para que
 * los productores lo invoquen. Los efectos reales siguen en
 * `src/server/automation-flows/service.ts`.
 *
 * Los cuatro eventos base tienen handlers reales y tenant-scoped. `contact.updated`
 * y eventos de integraciones aún no participan en el modelo visual.
 */

export type AutomationTriggerRegistration = {
  eventType: BusinessEventType;
  /** `executable` = hay un handler real en el motor actual. */
  status: "executable" | "pending";
  handler?:
    | "runFlowsForMessage"
    | "runFlowsForStageChange"
    | "runFlowsForNewLead"
    | "runFlowsForContactCreated";
  /** Texto del mensaje/etapa que se pasa al evaluador del flujo. */
  extractSubject: (payload: Record<string, unknown>) => string | null;
};

export const AUTOMATION_TRIGGER_REGISTRY: Readonly<
  Record<BusinessEventType, AutomationTriggerRegistration>
> = {
  "contact.created": {
    eventType: "contact.created",
    status: "executable",
    handler: "runFlowsForContactCreated",
    extractSubject: (payload) => (typeof payload.name === "string" ? payload.name : null),
  },
  "contact.updated": {
    eventType: "contact.updated",
    status: "pending",
    extractSubject: (payload) =>
      typeof payload.contactId === "string" ? payload.contactId : null,
  },
  "message.received": {
    eventType: "message.received",
    status: "executable",
    handler: "runFlowsForMessage",
    extractSubject: (payload) => (typeof payload.text === "string" ? payload.text : null),
  },
  "lead.created": {
    eventType: "lead.created",
    status: "executable",
    handler: "runFlowsForNewLead",
    extractSubject: (payload) => (typeof payload.leadId === "string" ? payload.leadId : null),
  },
  "lead.stage.changed": {
    eventType: "lead.stage.changed",
    status: "executable",
    handler: "runFlowsForStageChange",
    extractSubject: (payload) =>
      typeof payload.toStageId === "string" ? payload.toStageId : null,
  },
  "wordpress.lead.request.received": {
    eventType: "wordpress.lead.request.received",
    status: "pending",
    extractSubject: (payload) =>
      typeof payload.propertyId === "string" ? payload.propertyId : null,
  },
} as const;

/** Tipos del catálogo que el motor puede ejecutar hoy. */
export function executableAutomationEvents(): BusinessEventType[] {
  return (Object.keys(AUTOMATION_TRIGGER_REGISTRY) as BusinessEventType[]).filter(
    (type) => AUTOMATION_TRIGGER_REGISTRY[type].status === "executable"
  );
}

/**
 * Dedupe en memoria por (tenant, eventId). Best-effort y deliberadamente
 * volátil: el Prompt 40 persistirá la versión del workflow en cada ejecución y
 * moverá esta llave a la base. No sustituye la idempotencia del outbox.
 */
const seen = new Map<string, number>();
const SEEN_TTL_MS = 5 * 60_000;

export function isDuplicateAutomationEvent(
  organizationId: string,
  eventId: string
): boolean {
  const now = Date.now();
  for (const [key, stamp] of seen) {
    if (now - stamp > SEEN_TTL_MS) seen.delete(key);
  }
  const key = `${organizationId}:${eventId}`;
  if (seen.has(key)) return true;
  seen.set(key, now);
  return false;
}

export function resetAutomationTriggerDedupe(): void {
  seen.clear();
}

/**
 * Suscripción al bus de eventos de negocio. El outbox publica aquí; este
 * dispatcher aplica tenant, dedupe y estado del registro antes de invocar el
 * motor. Los eventos `pending` no generan efectos: se degradan sin ruido.
 * Import dinámico para evitar ciclos con el servicio de flujos.
 */
export async function subscribeAutomationTriggers(): Promise<() => void> {
  const { subscribeBusinessEvents } = await import("@/lib/events/business");
  return subscribeBusinessEvents({}, (event) => {
    const dispatch = prepareAutomationTrigger(event, event.organizationId);
    if (!dispatch || dispatch.duplicate || dispatch.registration.status !== "executable") return;
    const payload = event.payload as Record<string, unknown>;
    if (dispatch.registration.handler === "runFlowsForMessage") {
      const conversationId = payload.conversationId;
      const contactId = payload.contactId;
      if (typeof conversationId !== "string" || typeof contactId !== "string" || !dispatch.subject) return;
      void runFlowsForMessage({
        organizationId: event.organizationId,
        conversationId,
        contactId,
        text: dispatch.subject,
      }).catch((error) => console.error("[automation-triggers] falló message.received:", error));
      return;
    }
    if (dispatch.registration.handler === "runFlowsForContactCreated") {
      const contactId = payload.contactId;
      if (typeof contactId !== "string") return;
      void runFlowsForContactCreated({ organizationId: event.organizationId, contactId })
        .catch((error) => console.error("[automation-triggers] falló contact.created:", error));
      return;
    }
    if (dispatch.registration.handler === "runFlowsForNewLead") {
      const contactId = payload.contactId;
      if (typeof contactId !== "string") return;
      void runFlowsForNewLead({ organizationId: event.organizationId, contactId })
        .catch((error) => console.error("[automation-triggers] falló lead.created:", error));
      return;
    }
    if (dispatch.registration.handler === "runFlowsForStageChange") {
      const contactId = payload.contactId;
      if (typeof contactId !== "string" || !dispatch.subject) return;
      void runFlowsForStageChange({
        organizationId: event.organizationId,
        conversationId: null,
        contactId,
        toStageId: dispatch.subject,
      }).catch((error) => console.error("[automation-triggers] falló lead.stage.changed:", error));
    }
  });
}

export type AutomationTriggerDispatch = {
  event: BusinessEvent;
  registration: AutomationTriggerRegistration;
  subject: string | null;
  duplicate: boolean;
};

/**
 * Prepara un evento del catálogo para el motor: valida que el tenant del
 * evento sea el solicitado, que el tipo esté registrado y aplica dedupe.
 * No ejecuta nada; quien llama decide invocar el handler autorizado.
 */
export function prepareAutomationTrigger(
  event: BusinessEvent,
  organizationId: string
): AutomationTriggerDispatch | null {
  if (event.organizationId !== organizationId) return null;
  const registration = AUTOMATION_TRIGGER_REGISTRY[event.type];
  if (!registration) return null;
  return {
    event,
    registration,
    subject: registration.extractSubject(event.payload as Record<string, unknown>),
    duplicate: isDuplicateAutomationEvent(organizationId, event.eventId),
  };
}
