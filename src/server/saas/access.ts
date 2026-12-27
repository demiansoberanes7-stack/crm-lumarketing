import { and, count, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { limitMessage, type LimitKind } from "@/lib/saas";
import { featureOn } from "@/server/features";

const TTL_MS = 15_000;
const state = globalThis as typeof globalThis & { __saasSuspended?: { at: number; ids: Set<string> } };

/**
 * ¿El negocio está suspendido? Se pregunta en cada petición, así que la lista se
 * recuerda 15 segundos. Si la consulta falla nadie se queda afuera por eso: se
 * usa la última conocida.
 */
export async function isSuspended(organizationId: string): Promise<boolean> {
  if (!featureOn("saas")) return false;
  if (!state.__saasSuspended || Date.now() - state.__saasSuspended.at > TTL_MS) {
    try {
      const rows = await getDb().select({ id: schema.saasSubscription.organizationId }).from(schema.saasSubscription).where(eq(schema.saasSubscription.status, "suspendido"));
      state.__saasSuspended = { at: Date.now(), ids: new Set(rows.map((row) => row.id)) };
    } catch (error) {
      console.error("[saas] no se pudo leer la lista de suspendidos:", error instanceof Error ? error.name : typeof error);
      state.__saasSuspended = { at: Date.now(), ids: state.__saasSuspended?.ids ?? new Set() };
    }
  }
  return state.__saasSuspended.ids.has(organizationId);
}

/** Para que un cambio valga de inmediato en este proceso. */
export const forgetSuspensions = () => { state.__saasSuspended = undefined; };

export async function countUsage(organizationId: string, kind: LimitKind): Promise<number> {
  const { member, contact, catalogProduct } = schema;
  const db = getDb();
  const [row] = kind === "usuarios" ? await db.select({ n: count() }).from(member).where(scoped(member.organizationId, organizationId))
    : kind === "contactos" ? await db.select({ n: count() }).from(contact).where(scoped(contact.organizationId, organizationId, and(isNull(contact.archivedAt), eq(contact.isDraft, false))))
      : await db.select({ n: count() }).from(catalogProduct).where(scoped(catalogProduct.organizationId, organizationId));
  return row?.n ?? 0;
}

/**
 * Cuántos más caben en el plan, y qué decir cuando ya no. Solo frena lo que
 * captura el equipo: un prospecto que escribe o llena un formulario siempre entra.
 */
export async function planRoom(organizationId: string, kind: LimitKind): Promise<{ left: number; message: string }> {
  const free = { left: Infinity, message: "" };
  if (!featureOn("saas")) return free;
  const [plan] = await getDb()
    .select({ name: schema.saasPlan.name, usuarios: schema.saasPlan.maxUsers, contactos: schema.saasPlan.maxContacts, propiedades: schema.saasPlan.maxProperties })
    .from(schema.saasSubscription).innerJoin(schema.saasPlan, eq(schema.saasPlan.id, schema.saasSubscription.planId))
    .where(scoped(schema.saasSubscription.organizationId, organizationId)).limit(1);
  const max = plan?.[kind] ?? null;
  if (!plan || max === null) return free;
  return { left: Math.max(0, max - await countUsage(organizationId, kind)), message: limitMessage(plan.name, kind, max) };
}

/** Mensaje si ya no cabe uno más; `null` si cabe. */
export async function planBlock(organizationId: string, kind: LimitKind): Promise<string | null> {
  const { left, message } = await planRoom(organizationId, kind);
  return left > 0 ? null : message;
}
