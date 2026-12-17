import { desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { currentDiagnosticCorrelationId } from "@/server/diagnostics/context";

/**
 * Auditoría empresarial reutilizable.
 *
 * Registra empresa, actor (usuario, agente o sistema), acción, recurso, fecha,
 * resultado y correlación. Es best-effort: una auditoría caída no puede tumbar
 * la operación de negocio que ya se ejecutó. `metadata` pasa por
 * `sanitizeMetadata`, que elimina claves sensibles y acota tamaño/profundidad.
 */

export type AuditResult = "success" | "failure" | "denied";
export type AuditActorType = "user" | "agent" | "system";

export type AuditActor = {
  type?: AuditActorType;
  userId?: string | null;
  label?: string | null;
};

export type RecordAuditInput = {
  organizationId: string;
  actor?: AuditActor;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  result?: AuditResult;
  correlationId?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type AuditRecord = typeof schema.businessAuditLog.$inferSelect;

const SENSITIVE_KEY =
  /pass(word)?|token|secret|api[_-]?key|authorization|cookie|credential|cipher|(^|_)iv($|_)|(^|_)tag($|_)|session|refresh/i;
const REDACTED = "[REDACTED]";
const MAX_STRING = 300;
const MAX_ARRAY = 20;
const MAX_KEYS = 30;
const MAX_DEPTH = 3;

/** Copia acotada y sin datos sensibles; nunca lanza por valores raros. */
export function sanitizeMetadata(
  value: unknown,
  depth = 0
): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (depth >= MAX_DEPTH) return "[TRUNCATED]";
  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY)
      .map((entry) => sanitizeMetadata(entry, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, MAX_KEYS)) {
      out[key] = SENSITIVE_KEY.test(key) ? REDACTED : sanitizeMetadata(entry, depth + 1);
    }
    return out;
  }
  return String(value).slice(0, MAX_STRING);
}

export async function recordAuditEvent(input: RecordAuditInput): Promise<void> {
  try {
    const actor = input.actor ?? {};
    await getDb()
      .insert(schema.businessAuditLog)
      .values({
        id: newId("auditLog"),
        organizationId: input.organizationId,
        actorType: actor.type ?? (actor.userId ? "user" : "system"),
        actorUserId: actor.userId ?? null,
        actorLabel: actor.label?.slice(0, 255) ?? null,
        action: input.action.slice(0, 120),
        resourceType: input.resourceType.slice(0, 60),
        resourceId: input.resourceId?.slice(0, 255) ?? null,
        result: input.result ?? "success",
        correlationId:
          (input.correlationId ?? currentDiagnosticCorrelationId())?.slice(0, 255) ?? null,
        metadata: input.metadata
          ? (sanitizeMetadata(input.metadata) as Record<string, unknown>)
          : null,
      });
  } catch (error) {
    console.error("[audit] no se pudo registrar el evento", input.action, error);
  }
}

export type ListAuditFilters = {
  resourceType?: string;
  action?: string;
  result?: AuditResult;
  from?: Date;
  to?: Date;
  limit?: number;
  offset?: number;
};

export async function listAuditEvents(
  organizationId: string,
  filters: ListAuditFilters = {}
): Promise<AuditRecord[]> {
  const conditions: (SQL | undefined)[] = [];
  if (filters.resourceType) conditions.push(eq(schema.businessAuditLog.resourceType, filters.resourceType));
  if (filters.action) conditions.push(eq(schema.businessAuditLog.action, filters.action));
  if (filters.result) conditions.push(eq(schema.businessAuditLog.result, filters.result));
  if (filters.from) conditions.push(gte(schema.businessAuditLog.createdAt, filters.from));
  if (filters.to) conditions.push(lte(schema.businessAuditLog.createdAt, filters.to));

  return getDb()
    .select()
    .from(schema.businessAuditLog)
    .where(scoped(schema.businessAuditLog.organizationId, organizationId, ...conditions))
    .orderBy(desc(schema.businessAuditLog.createdAt), desc(schema.businessAuditLog.id))
    .limit(filters.limit ?? 50)
    .offset(filters.offset ?? 0);
}
