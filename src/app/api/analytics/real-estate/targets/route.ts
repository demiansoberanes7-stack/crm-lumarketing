import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { validateProjectMember } from "@/server/projects/members";

export const dynamic = "force-dynamic";

const targetSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mes inválido (YYYY-MM)"),
  targetCents: z.number().int().positive(),
  userId: z.string().min(1).nullable().optional(),
});

/** Solo administración puede fijar metas; null = meta de equipo. */
export const POST = withPermission("finances:write", async (session, req: Request) => {
  const body = await parseBody(req, targetSchema);
  if (!body.ok) return body.response;
  const { month, targetCents, userId } = body.data;
  if (userId) {
    try {
      await validateProjectMember(session.organizationId, userId);
    } catch {
      return apiError(422, "invalid_member", "El asesor debe pertenecer a este negocio.");
    }
  }
  const db = getDb();
  const existing = await db.select({ id: schema.analyticsTarget.id })
    .from(schema.analyticsTarget)
    .where(and(
      scoped(schema.analyticsTarget.organizationId, session.organizationId),
      eq(schema.analyticsTarget.month, month),
      userId ? eq(schema.analyticsTarget.userId, userId) : isNull(schema.analyticsTarget.userId)
    ))
    .limit(1);
  if (existing[0]) {
    await db.update(schema.analyticsTarget)
      .set({ targetCents, updatedAt: new Date() })
      .where(eq(schema.analyticsTarget.id, existing[0].id));
    return Response.json({ ok: true, updated: true });
  }
  await db.insert(schema.analyticsTarget).values({
    id: newId("analyticsTarget"),
    organizationId: session.organizationId,
    userId: userId ?? null,
    month,
    targetCents,
  });
  return Response.json({ ok: true, updated: false }, { status: 201 });
});
