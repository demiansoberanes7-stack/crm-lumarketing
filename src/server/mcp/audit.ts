import { getDb } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { recordAudit } from "@/server/audit/record";
import { mcpActionAudit } from "@/lib/db/schema";
import type { McpActionKind, McpPrincipal } from "@/server/mcp/oauth";

/**
 * Persistencia de trazabilidad: cada llamada MCP queda en `mcp_action_audit`
 * (borrada en cascada con la organización), también las consultas. Nunca lanza:
 * una tabla caída no debe tumbar una operación ya ejecutada.
 */

const MAX_INPUT_CHARS = 2000;
const MAX_SUMMARY_CHARS = 500;

export type McpAuditEntry = {
  principal: McpPrincipal;
  action: string;
  domain: string;
  kind: McpActionKind;
  scope: string;
  status: "ok" | "error";
  input?: unknown;
  resultSummary?: string;
};

const SAFE_KEY = /(^|_)ids?$|Ids?$|^(status|channel|stage|limit|cursor|currency|priority|domain|kind|period|language|template_name|handled_by|assigned_to|updated_after|due_at)$/;

/**
 * Qué se pidió, sin guardar qué decía: de un mensaje, una nota, un nombre o un
 * teléfono queda solo cuántos caracteres traía.
 */
export function redactInput(value: unknown, key = ""): unknown {
  if (typeof value === "string") return SAFE_KEY.test(key) ? value : `[${value.length} caracteres]`;
  if (Array.isArray(value)) return value.map((item) => redactInput(item, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, redactInput(item, name)]));
  }
  return value;
}

function safeJson(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return null;
  try {
    const json = JSON.stringify(value);
    if (json === undefined) return null;
    return json.length > max ? `${json.slice(0, max)}…` : json;
  } catch {
    return null;
  }
}

export async function recordMcpAction(entry: McpAuditEntry): Promise<void> {
  if (entry.status === "ok" && entry.kind !== "read") {
    await recordAudit({
      organizationId: entry.principal.organizationId, actorUserId: entry.principal.userId, actorRole: "asistente",
      module: "Copiloto", action: entry.kind === "delete" ? "eliminar" : entry.kind === "send" ? "enviar" : "cambiar",
      recordLabel: entry.action, detail: "Desde un asistente de IA conectado",
    });
  }
  try {
    await getDb()
      .insert(mcpActionAudit)
      .values({
        id: newId("mcpAudit"),
        organizationId: entry.principal.organizationId,
        userId: entry.principal.userId,
        clientId: entry.principal.clientId,
        action: entry.action,
        domain: entry.domain,
        kind: entry.kind,
        scope: entry.scope,
        status: entry.status,
        input: safeJson(redactInput(entry.input), MAX_INPUT_CHARS),
        resultSummary: entry.resultSummary?.slice(0, MAX_SUMMARY_CHARS) ?? null,
      });
  } catch (error) {
    console.error("[mcp] no se pudo auditar la acción", entry.action, error);
  }
}
