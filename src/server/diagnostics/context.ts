import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

const correlationContext = new AsyncLocalStorage<{ correlationId: string; userId?: string }>();

export function withDiagnosticCorrelation<T>(
  operation: (correlationId: string) => Promise<T>,
  correlationId: string = randomUUID(),
  userId?: string
): Promise<T> {
  return correlationContext.run({ correlationId, userId }, () => operation(correlationId));
}

export function currentDiagnosticCorrelationId(): string | undefined {
  return correlationContext.getStore()?.correlationId;
}

/** Quién hizo la petición en curso. Vacío en workers y webhooks. */
export function currentActorUserId(): string | undefined {
  return correlationContext.getStore()?.userId;
}
