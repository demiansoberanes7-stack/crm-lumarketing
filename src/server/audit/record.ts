import { eq, lt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import type { SessionContext } from "@/lib/auth/session";
import { requestClientKeyFromHeaders } from "@/lib/http/body";
import { AUDIT_ACCESS, auditModule, deviceName, type AuditAction, type AuditChange } from "@/lib/audit/catalog";
import { SETTINGS_LABELS } from "@/config/nav";
import { diffRows } from "./diff";
import { auditEnabled } from "./flag";
import { auditTarget, rowLabel } from "./targets";

/**
 * Registro de actividad. Se engancha en `withAuth`, así que toda ruta con sesión
 * queda cubierta sin que cada módulo tenga que acordarse. Nunca lanza: perder un
 * renglón del registro no debe impedir guardar una cotización.
 */

type Row = Record<string, unknown>;
export type AuditEntry = {
  organizationId: string;
  actorUserId: string;
  actorRole: string;
  actorName?: string;
  module: string;
  action: AuditAction;
  recordId?: string | null;
  recordLabel?: string | null;
  changes?: AuditChange[];
  detail?: string | null;
  headers?: Headers | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

/** Consultas con POST, pruebas y avisos de lectura: no son actividad de nadie. */
const SKIP = /^(events|search|dashboard|notifications(\/|$)|prospects|intel|dev|copilot|lab\/chat|inicio\/command|calendar\/availability|catalog\/(location-from-map-url|public)|admin\/(performance|data-cleanup\/preview)|settings\/(sessions|notifications\/rules\/preview))|\/(preview|test|parse|audience|proyeccion|typing|read)$/;
/** Descargas que sacan información del CRM. */
const EXPORT = /(^|\/)(export|pdf|docx)$/;

export async function recordAudit(entry: AuditEntry): Promise<void> {
  if (!auditEnabled()) return;
  try {
    const db = getDb();
    const name = entry.actorName
      ?? (await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, entry.actorUserId)).limit(1))[0]?.name
      ?? "Cuenta eliminada";
    const ip = entry.ipAddress ?? (entry.headers ? requestClientKeyFromHeaders(entry.headers) : null);
    await db.insert(schema.auditEvent).values({
      id: newId("auditEvent"),
      organizationId: entry.organizationId,
      actorUserId: entry.actorUserId,
      actorName: name.slice(0, 255),
      actorRole: entry.actorRole.slice(0, 32),
      module: entry.module,
      action: entry.action,
      recordId: entry.recordId?.slice(0, 255) ?? null,
      recordLabel: entry.recordLabel?.slice(0, 255) ?? null,
      changes: entry.changes?.length ? entry.changes : null,
      detail: entry.detail?.slice(0, 255) ?? null,
      ipAddress: ip && ip !== "unknown" ? ip.slice(0, 45) : null,
      userAgent: (entry.userAgent ?? entry.headers?.get("user-agent"))?.slice(0, 512) ?? null,
      // La hora la pone el servidor, como en las sesiones: la base puede tener otra zona.
      createdAt: new Date(),
    });
  } catch (error) {
    console.error("[audit] no se pudo registrar", entry.module, entry.action, error instanceof Error ? error.name : typeof error);
  }
}

/** Los campos que se tocaron, sin su valor: en Ajustes hay claves. */
async function bodyKeys(request: Request): Promise<string | null> {
  if (!request.headers.get("content-type")?.includes("application/json") || Number(request.headers.get("content-length") ?? 0) > 64_000) return null;
  const body = await request.clone().json().catch(() => null) as unknown;
  return body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body).slice(0, 12).join(", ") : null;
}

/** El registro recién creado, tal como lo contesta la ruta: `{ id }` o `{ contact: { id, … } }`. */
async function createdRow(response: Response): Promise<Row | null> {
  if (!response.headers.get("content-type")?.includes("application/json")) return null;
  const body = await response.clone().json().catch(() => null) as Row | null;
  if (!body || typeof body !== "object") return null;
  if (typeof body.id === "string") return body;
  return (Object.values(body).find((value) => value && typeof value === "object" && typeof (value as Row).id === "string") as Row | undefined) ?? null;
}

const actionOf = (method: string, path: string, after: Row | null, before: Row | null): AuditAction => {
  if (EXPORT.test(path)) return "descargar";
  if (/\/(send|start)$/.test(path) || /^conversations\/[^/]+\/messages/.test(path)) return "enviar";
  if (/^projects\/[^/]+\/control$/.test(path)) return "cambiar";
  if (method === "DELETE") return after ? "archivar" : "eliminar";
  if (before && after && "archivedAt" in after && Boolean(before.archivedAt) !== Boolean(after.archivedAt)) return after.archivedAt ? "archivar" : "recuperar";
  return method === "POST" && !before ? "crear" : "cambiar";
};

/**
 * Se llama antes de atender la petición; devuelve con qué cerrarla. Solo lee la
 * base antes del cambio cuando la ruta apunta a un registro conocido.
 */
export async function beginAudit(session: SessionContext, request: Request | undefined): Promise<((response: Response) => void) | null> {
  if (!request || !auditEnabled()) return null;
  try {
    const path = new URL(request.url).pathname.replace(/^\/api\//, "");
    const method = request.method.toUpperCase();
    const exporting = EXPORT.test(path);
    if ((method === "GET" && !exporting) || method === "HEAD" || SKIP.test(path)) return null;
    const [first = "", second = ""] = path.split("/");
    const target = exporting ? null : auditTarget(path, session.organizationId);
    const [before, keys] = await Promise.all([
      target?.read().catch(() => null) ?? null,
      !target && ["settings", "integrations", "admin", "agent"].includes(first) ? bodyKeys(request) : null,
    ]);
    const headers = new Headers(request.headers);
    return (response) => {
      if (!response.ok) return;
      const created = method === "POST" && !target ? createdRow(response) : Promise.resolve(null);
      void (async () => {
        const [after, row] = await Promise.all([target?.read().catch(() => null) ?? null, created]);
        const team = path === "settings/team";
        const changes = team ? teamChanges(before, after) : diffRows(before, after);
        // Marcar como leído y similares: se guardó, pero la persona no cambió nada.
        if (target && before && after && changes.length === 0) return;
        const action = team ? "cambiar" : actionOf(method, path, after, before);
        await recordAudit({
          organizationId: session.organizationId,
          actorUserId: session.userId,
          actorRole: session.visiting ? "soporte" : session.role,
          module: team ? "Equipo" : auditModule(first),
          action,
          recordId: team ? null : target?.id ?? (row?.id as string | undefined),
          recordLabel: team ? "Equipo" : rowLabel(after) ?? rowLabel(before) ?? rowLabel(row) ?? (["settings", "admin", "integrations"].includes(first) ? SETTINGS_LABELS[second] ?? second : null),
          changes,
          detail: keys ? `Campos: ${keys}` : null,
          headers,
        });
      })().catch(() => undefined);
    };
  } catch {
    return null;
  }
}

/** Personas que entraron, salieron o cambiaron de rol. */
export function teamChanges(before: Row | null, after: Row | null): AuditChange[] {
  const names = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const role = (row: Row | null, name: string) => (row?.[name] as string | undefined) ?? null;
  return [...names].filter((name) => role(before, name) !== role(after, name)).map((name) => ({ field: name, from: role(before, name), to: role(after, name) }));
}

/** Un acceso. Avisa si esa persona nunca había entrado desde ese tipo de equipo. */
export async function recordSignIn(session: { userId: string; activeOrganizationId?: string | null; ipAddress?: string | null; userAgent?: string | null }): Promise<void> {
  if (!auditEnabled() || !session.activeOrganizationId) return;
  try {
    const db = getDb();
    const event = schema.auditEvent;
    const { and, desc } = await import("drizzle-orm");
    const [member] = await db.select({ role: schema.member.role }).from(schema.member)
      .where(and(eq(schema.member.organizationId, session.activeOrganizationId), eq(schema.member.userId, session.userId))).limit(1);
    const earlier = await db.select({ userAgent: event.userAgent }).from(event)
      .where(and(eq(event.organizationId, session.activeOrganizationId), eq(event.actorUserId, session.userId), eq(event.action, "entrar")))
      .orderBy(desc(event.createdAt)).limit(200);
    const device = deviceName(session.userAgent);
    const unusual = earlier.length > 0 && !earlier.some((item) => deviceName(item.userAgent) === device);
    await recordAudit({
      organizationId: session.activeOrganizationId, actorUserId: session.userId, actorRole: member?.role ?? "member",
      module: AUDIT_ACCESS, action: "entrar", recordLabel: device, detail: unusual ? NEW_DEVICE : null,
      ipAddress: session.ipAddress || null, userAgent: session.userAgent,
    });
  } catch {
    // Entrar al CRM nunca depende del registro.
  }
}
export const NEW_DEVICE = "Equipo nuevo para esta persona";

const DAY_MS = 86_400_000;
const state = globalThis as typeof globalThis & { __auditPurge?: ReturnType<typeof setInterval> };

export async function purgeAudit(now = Date.now()): Promise<void> {
  const days = Number(process.env.AUDIT_RETENTION_DAYS);
  await getDb().delete(schema.auditEvent).where(lt(schema.auditEvent.createdAt, new Date(now - (Number.isFinite(days) && days >= 30 ? days : 365) * DAY_MS)));
}

/** Lo más viejo que el plazo se borra una vez al día: el plan gratuito de la base tiene poco espacio. */
export function startAuditPurge(): Promise<void> {
  if (!state.__auditPurge) {
    state.__auditPurge = setInterval(() => void purgeAudit().catch(() => undefined), DAY_MS);
    state.__auditPurge.unref?.();
  }
  return Promise.resolve();
}
