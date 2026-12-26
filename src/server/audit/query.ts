import { and, desc, eq, gte, ilike, inArray, lt, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { auditField, deviceName, type AuditChange } from "@/lib/audit/catalog";

export const auditFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  user: z.string().max(255).optional(),
  module: z.string().max(40).optional(),
  action: z.string().max(20).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /** Último renglón visto: `fecha|id`. */
  after: z.string().max(300).optional(),
});
const PAGE = 50;
const like = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

export async function listAudit(organizationId: string, filter: z.infer<typeof auditFilterSchema>) {
  const event = schema.auditEvent;
  const db = getDb();
  const [at, id] = filter.after?.split("|") ?? [];
  const cursor = at && id && !Number.isNaN(Date.parse(at)) ? new Date(at) : null;
  const rows = await db.select().from(event).where(scoped(event.organizationId, organizationId, and(
    filter.q ? or(ilike(event.recordLabel, like(filter.q)), ilike(event.actorName, like(filter.q)), ilike(event.detail, like(filter.q))) : undefined,
    filter.user ? eq(event.actorUserId, filter.user) : undefined,
    filter.module ? eq(event.module, filter.module) : undefined,
    filter.action ? eq(event.action, filter.action) : undefined,
    filter.from ? gte(event.createdAt, filter.from) : undefined,
    filter.to ? lte(event.createdAt, filter.to) : undefined,
    // La fecha guarda microsegundos y el navegador solo milisegundos.
    cursor ? or(lt(sql`date_trunc('milliseconds', ${event.createdAt})`, sql`${cursor.toISOString()}::timestamp`), and(eq(sql`date_trunc('milliseconds', ${event.createdAt})`, sql`${cursor.toISOString()}::timestamp`), lt(event.id, id!))) : undefined
  ))).orderBy(desc(sql`date_trunc('milliseconds', ${event.createdAt})`), desc(event.id)).limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const names = await namesOf(organizationId, page.flatMap((row) => (row.changes ?? []).flatMap((change) => [change.from, change.to])));
  const last = page.at(-1);
  return {
    events: page.map((row) => ({
      id: row.id, at: row.createdAt.toISOString(), actor: row.actorName, actorRole: row.actorRole, module: row.module, action: row.action,
      recordLabel: row.recordLabel, detail: row.detail, ip: row.ipAddress, device: row.userAgent ? deviceName(row.userAgent) : null,
      changes: (row.changes ?? []).map((change: AuditChange) => ({
        field: auditField(change.field), from: names.get(change.from ?? "") ?? change.from, to: names.get(change.to ?? "") ?? change.to,
      })),
    })),
    next: rows.length > PAGE && last ? `${last.createdAt.toISOString()}|${last.id}` : null,
  };
}

/** Los identificadores que aparecen como valor se leen por su nombre, siempre dentro del negocio. */
async function namesOf(organizationId: string, values: Array<string | null>): Promise<Map<string, string>> {
  const ids = [...new Set(values.filter((value): value is string => !!value && /^[A-Za-z0-9_-]{12,64}$/.test(value)))].slice(0, 300);
  if (ids.length === 0) return new Map();
  const db = getDb();
  const people = db.select({ id: schema.user.id, name: schema.user.name }).from(schema.member).innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(scoped(schema.member.organizationId, organizationId, inArray(schema.user.id, ids)));
  const lists = await Promise.all([people, ...[schema.pipelineStage, schema.projectStage, schema.contact, schema.supplier].map((table) =>
    db.select({ id: table.id, name: table.name }).from(table).where(scoped(table.organizationId, organizationId, inArray(table.id, ids))))]);
  return new Map(lists.flat().map((row) => [row.id, row.name ?? "Sin nombre"]));
}
