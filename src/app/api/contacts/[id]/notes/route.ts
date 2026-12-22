import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { addContactNote } from "@/server/contacts";
import { canAccessContact } from "@/server/pipeline-inmobiliario/access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };
const createSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});

export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  if (!(await canAccessContact(session, id))) {
    return apiError(404, "not_found", "Contacto no encontrado");
  }
  const db = getDb();
  const notes = await db
    .select({
      id: schema.contactNote.id,
      body: schema.contactNote.body,
      source: schema.contactNote.source,
      createdBy: schema.contactNote.createdBy,
      createdAt: schema.contactNote.createdAt,
      author: schema.user.name,
    })
    .from(schema.contactNote)
    .leftJoin(schema.user, eq(schema.contactNote.createdBy, schema.user.id))
    .where(
      scoped(
        schema.contactNote.organizationId,
        session.organizationId,
        eq(schema.contactNote.contactId, id)
      )
    )
    .orderBy(desc(schema.contactNote.createdAt), desc(schema.contactNote.id))
    .limit(100);
  return Response.json({
    notes: notes.map((note) => ({
      ...note,
      createdAt: note.createdAt.toISOString(),
    })),
  });
});

export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  if (!(await canAccessContact(session, id))) {
    return apiError(404, "not_found", "Contacto no encontrado");
  }
  const result = await addContactNote({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    contactId: id,
    body: body.data.body,
  });
  if (!result.ok) return apiError(404, result.code, result.message);
  return Response.json({ noteId: result.noteId }, { status: 201 });
});
