import { eq, isNull, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { apiError, withAuth } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/**
 * Qué registros le pertenecen a un asesor.
 *
 * Una sola definición para listas, detalles, PDF y buscador: si cada ruta
 * escribe la suya, la que lo olvida filtra clientes ajenos. Propietario y
 * administrador ven todo (`advisorId` devuelve null).
 */
export function advisorId(session: Pick<SessionContext, "role" | "userId">): string | null {
  return canManageTeam(session.role) ? null : session.userId;
}

/** El contacto al que apunta la fila está asignado a este asesor. */
function contactIsMine(organizationId: PgColumn, contactId: PgColumn, userId: string): SQL {
  return sql`exists (select 1 from contact own_contact where own_contact.id = ${contactId} and own_contact.organization_id = ${organizationId} and own_contact.assigned_user_id = ${userId})`;
}

export const mine = {
  quote: (userId: string) =>
    or(eq(schema.quote.createdBy, userId), contactIsMine(schema.quote.organizationId, schema.quote.contactId, userId))!,
  offer: (userId: string) =>
    or(eq(schema.propertyOffer.advisorUserId, userId), contactIsMine(schema.propertyOffer.organizationId, schema.propertyOffer.contactId, userId))!,
  rental: (userId: string) =>
    or(eq(schema.rentalContract.assignedUserId, userId), contactIsMine(schema.rentalContract.organizationId, schema.rentalContract.contactId, userId))!,
  booking: (userId: string) =>
    or(eq(schema.booking.userId, userId), contactIsMine(schema.booking.organizationId, schema.booking.contactId, userId))!,
  task: (userId: string) =>
    or(
      eq(schema.projectTask.assigneeId, userId),
      sql`exists (select 1 from project own_project where own_project.id = ${schema.projectTask.projectId} and own_project.organization_id = ${schema.projectTask.organizationId} and own_project.assigned_user_id = ${userId})`
    )!,
  project: (userId: string) => eq(schema.project.assignedUserId, userId),
  contact: (userId: string) => eq(schema.contact.assignedUserId, userId),
  /** El inventario sin asesor es de todos para consultar y mover su estatus; editarlo, ver `canEditProduct`. */
  visibleProduct: (userId: string) =>
    or(isNull(schema.catalogProduct.assignedUserId), eq(schema.catalogProduct.assignedUserId, userId))!,
};

const TABLES = {
  quote: schema.quote,
  offer: schema.propertyOffer,
  rental: schema.rentalContract,
  booking: schema.booking,
  task: schema.projectTask,
  project: schema.project,
  contact: schema.contact,
  visibleProduct: schema.catalogProduct,
} as const;

/** ¿Puede esta persona abrir o cambiar este registro concreto? */
export async function canAccess(
  session: Pick<SessionContext, "role" | "userId" | "organizationId">,
  kind: keyof typeof mine,
  id: string
): Promise<boolean> {
  const userId = advisorId(session);
  if (!userId) return true;
  const table = TABLES[kind];
  const rows = await getDb()
    .select({ id: table.id })
    .from(table as typeof schema.contact)
    .where(scoped(table.organizationId, session.organizationId, eq(table.id, id), mine[kind](userId)))
    .limit(1);
  return rows.length > 0;
}

/** El contacto es de este negocio y, para un asesor, suyo. */
export async function contactExists(session: SessionContext, contactId: string): Promise<boolean> {
  const userId = advisorId(session);
  const rows = await getDb()
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, session.organizationId, eq(schema.contact.id, contactId), userId ? mine.contact(userId) : undefined))
    .limit(1);
  return rows.length > 0;
}

type IdContext = { params: Promise<{ id: string }> };

/**
 * `withAuth` para rutas `/algo/[id]/…`: un asesor recibe 404 —no 403— ante un
 * registro ajeno, para no confirmarle que existe.
 */
export function withOwnRecord<Req, Ctx extends IdContext>(
  kind: keyof typeof mine,
  notFound: string,
  handler: (session: SessionContext, req: Req, ctx: Ctx) => Promise<Response>
) {
  return withAuth(async (session, req: Req, ctx: Ctx) => {
    const { id } = await ctx.params;
    if (!(await canAccess(session, kind, id))) return apiError(404, "not_found", notFound);
    return handler(session, req, ctx);
  });
}

/** Rutas que solo usan propietario y administrador. */
export function withManager<Args extends unknown[]>(
  handler: (session: SessionContext, ...args: Args) => Promise<Response>
) {
  return withAuth<Args>(async (session, ...args) =>
    canManageTeam(session.role)
      ? handler(session, ...args)
      : apiError(403, "forbidden", "Solo administración puede hacer este cambio.")
  );
}
