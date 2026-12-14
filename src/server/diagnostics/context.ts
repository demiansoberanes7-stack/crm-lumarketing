import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

const correlationContext = new AsyncLocalStorage<string>();

export function withDiagnosticCorrelation<T>(
  operation: (correlationId: string) => Promise<T>,
  correlationId: string = randomUUID()
): Promise<T> {
  return correlationContext.run(correlationId, () => operation(correlationId));
}

export function currentDiagnosticCorrelationId(): string | undefined {
  return correlationContext.getStore();
}
