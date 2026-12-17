import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  businessEventSchema,
  findBusinessEventDefinition,
  type BusinessEvent,
  type BusinessEventPayload,
  type BusinessEventSource,
  type BusinessEventType,
} from "./catalog";

export class BusinessEventValidationError extends Error {
  readonly type: string;
  readonly issues: string[];

  constructor(type: string, issues: string[]) {
    super(`Evento empresarial inválido (${type}): ${issues.join("; ")}`);
    this.name = "BusinessEventValidationError";
    this.type = type;
    this.issues = issues;
  }
}

export type BusinessEventInput<T extends BusinessEventType> = {
  type: T;
  organizationId: string;
  source: BusinessEventSource;
  payload: BusinessEventPayload<T>;
  correlationId?: string | null;
  occurredAt?: string;
  eventId?: string;
};

export function validateBusinessEvent(value: unknown): BusinessEvent {
  const parsed = businessEventSchema.safeParse(value);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "body"}: ${issue.message}`
    );
    throw new BusinessEventValidationError("desconocido", issues);
  }
  return parsed.data;
}

export function createBusinessEvent<T extends BusinessEventType>(
  input: BusinessEventInput<T>
): BusinessEvent {
  const definition = findBusinessEventDefinition(input.type);
  if (!definition) {
    throw new BusinessEventValidationError(input.type, ["tipo o versión no registrados"]);
  }
  const candidate = {
    eventId: input.eventId ?? `evt_${randomUUID()}`,
    type: input.type,
    version: definition.version,
    organizationId: input.organizationId,
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    source: input.source,
    correlationId: input.correlationId ?? null,
    payload: input.payload,
  };
  const parsed = definition.schema.safeParse(candidate);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "body"}: ${issue.message}`
    );
    throw new BusinessEventValidationError(input.type, issues);
  }
  return validateBusinessEvent(parsed.data);
}

const globalForEvents = globalThis as unknown as {
  __businessEventBus?: EventEmitter;
};

function getBus(): EventEmitter {
  if (!globalForEvents.__businessEventBus) {
    const bus = new EventEmitter();
    bus.setMaxListeners(200);
    globalForEvents.__businessEventBus = bus;
  }
  return globalForEvents.__businessEventBus;
}

export function publishBusinessEvent<T extends BusinessEventType>(
  input: BusinessEventInput<T>
): BusinessEvent {
  const event = createBusinessEvent(input);
  getBus().emit("business-event", event);
  return event;
}

export type BusinessEventSubscription = {
  organizationId?: string;
  types?: readonly BusinessEventType[];
};

export function subscribeBusinessEvents(
  options: BusinessEventSubscription,
  handler: (event: BusinessEvent) => void
): () => void {
  const listener = (event: BusinessEvent) => {
    if (options.organizationId && event.organizationId !== options.organizationId) return;
    if (options.types && !options.types.includes(event.type)) return;
    handler(event);
  };
  getBus().on("business-event", listener);
  return () => getBus().off("business-event", listener);
}
