import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getAuth } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { isInstanceOwner, resolveMembership, resolveOperatorVisit } from "@/server/auth/on-signup";

export const dynamic = "force-dynamic";

/** Negocios a los que puede cambiar: los suyos o, si opera la instancia, todos. */
export const GET = withAuth(async (session) => {
  const db = getDb();
  const columns = { id: schema.organization.id, name: schema.organization.name, slug: schema.organization.slug };
  // Cruza negocios a propósito: son datos de ruta del usuario, no de un negocio.
  const rows = session.role === "owner" && await isInstanceOwner(session.userId)
    ? (await db.select(columns).from(schema.organization)
        .orderBy(asc(schema.organization.createdAt), asc(schema.organization.id)))
        .map((organization) => ({ ...organization, role: "owner" }))
    : await db.select({ ...columns, role: schema.member.role }).from(schema.member)
        .innerJoin(schema.organization, eq(schema.organization.id, schema.member.organizationId))
        .where(eq(schema.member.userId, session.userId));
  return Response.json({
    organizations: rows.map((organization) => ({
      ...organization,
      active: organization.id === session.organizationId,
    })),
  });
});

const switchSchema = z.object({
  /** Vacío = volver al negocio propio. */
  organizationId: z.string().trim().min(1).max(255).nullable(),
});

export const POST = async (req: Request) => {
  const authSession = await getAuth().api.getSession({ headers: req.headers });
  if (!authSession) return apiError(401, "unauthorized", "No autenticado");
  const body = await parseBody(req, switchSchema);
  if (!body.ok) return body.response;

  const { user } = authSession;
  const wanted = body.data.organizationId;
  const membership = await resolveMembership(user.id, wanted);
  const visit = !membership && wanted ? await resolveOperatorVisit(user.id, wanted) : null;
  const target = membership ?? visit;
  if (!target) return apiError(403, "organization_forbidden", "No perteneces a ese negocio.");

  await getDb().transaction(async (tx) => {
    await tx.update(schema.session)
      .set({ activeOrganizationId: target.organizationId, updatedAt: new Date() })
      .where(eq(schema.session.id, authSession.session.id));
    // Entrar a los datos de otro negocio siempre deja constancia.
    if (visit) {
      await tx.insert(schema.instanceAdminAudit).values({
        id: newId("instanceAdminAudit"), actorUserId: user.id, actorEmail: user.email,
        action: "organization.enter", targetOrganizationId: visit.organizationId,
        targetOrganizationName: visit.organizationName,
      });
    }
  });
  return Response.json({ ok: true, organizationId: target.organizationId });
};
