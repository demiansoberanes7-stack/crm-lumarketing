/**
 * Contrato mínimo de evento de dominio. Es un dato puro: la persistencia, el
 * idempotency key y el transporte se definen en la iniciativa R-05.
 */

export type DomainEventActor = {
  type: "user" | "agent" | "system";
  id?: string | null;
  label?: string | null;
};

export type DomainEvent<Type extends string = string, Payload = unknown> = {
  readonly eventId: string;
  readonly type: Type;
  readonly occurredAt: string;
  readonly organizationId: string;
  readonly actor?: DomainEventActor;
  readonly correlationId?: string | null;
  readonly payload: Payload;
};

export function defineDomainEvent<Type extends string, Payload>(
  event: DomainEvent<Type, Payload>
): DomainEvent<Type, Payload> {
  return event;
}

export function isDomainEvent(value: unknown): value is DomainEvent {
  return (
    typeof value === "object" &&
    value !== null &&
    "eventId" in value &&
    "type" in value &&
    "occurredAt" in value &&
    "organizationId" in value &&
    "payload" in value
  );
}
