import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { getAuth } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

export const GET = withOwner(async (session) => {
  // Memberships are user-owned routing data, so this intentionally spans the
  // user's organizations instead of applying the active-tenant filter.
  const rows = await getDb()
    .select({
      id: schema.organization.id,
      name: schema.organization.name,
      slug: schema.organization.slug,
      role: schema.member.role,
    })
    .from(schema.member)
    .innerJoin(schema.organization, eq(schema.organization.id, schema.member.organizationId))
    .where(eq(schema.member.userId, session.userId));
  return Response.json({
    organizations: rows.map((organization) => ({
      ...organization,
      active: organization.id === session.organizationId,
    })),
  });
});

const switchSchema = z.object({ organizationId: z.string().trim().min(1).max(255) });

export const POST = async (req: Request) => {
  const authSession = await getAuth().api.getSession({ headers: req.headers });
  if (!authSession) return apiError(401, "unauthorized", "No autenticado");
  const body = await parseBody(req, switchSchema);
  if (!body.ok) return body.response;

  const [membership] = await getDb()
    .select({ organizationId: schema.member.organizationId })
    .from(schema.member)
    .where(and(
      eq(schema.member.userId, authSession.user.id),
      eq(schema.member.organizationId, body.data.organizationId),
    ))
    .limit(1);
  if (!membership) return apiError(403, "organization_forbidden", "No perteneces a ese negocio.");

  await getDb()
    .update(schema.session)
    .set({ activeOrganizationId: membership.organizationId, updatedAt: new Date() })
    .where(eq(schema.session.id, authSession.session.id));
  return Response.json({ ok: true, organizationId: membership.organizationId });
};
