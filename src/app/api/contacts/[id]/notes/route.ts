import { and, asc, eq } from "drizzle-orm";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { z } from "zod";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withPermission("contacts:access", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const db = getDb();
  const [contact] = await db
    .select({ id: schema.contact.id, notes: schema.contact.notes, createdAt: schema.contact.createdAt })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, session.organizationId, eq(schema.contact.id, id)))
    .limit(1);
  if (!contact) return apiError(404, "not_found", "Contacto no encontrado");

  const rows = await db
    .select({
      id: schema.contactNote.id,
      body: schema.contactNote.body,
      source: schema.contactNote.source,
      createdBy: schema.contactNote.createdBy,
      createdAt: schema.contactNote.createdAt,
    })
    .from(schema.contactNote)
    .where(
      scoped(
        schema.contactNote.organizationId,
        session.organizationId,
        eq(schema.contactNote.contactId, id)
      )
    )
    .orderBy(asc(schema.contactNote.createdAt), asc(schema.contactNote.id))
    .limit(500);
  const notes = rows.map((note) => ({ ...note, source: note.source ?? "manual" }));
  const legacyText = contact.notes?.trim();
  if (legacyText && rows.length === 0) {
    notes.unshift({
      id: `legacy-${contact.id}`,
      body: legacyText,
      source: "legacy",
      createdBy: null,
      createdAt: contact.createdAt,
    });
  }
  notes.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return Response.json({ notes });
});

const postSchema = z.object({ body: z.string().trim().min(1).max(4000) });

export const POST = withPermission("contacts:access", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const [contact] = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, session.organizationId, eq(schema.contact.id, id)))
    .limit(1);
  if (!contact) return apiError(404, "not_found", "Contacto no encontrado");

  const noteId = newId("contactNote");
  const createdAt = new Date();
  await db.transaction(async (tx) => {
    await tx.insert(schema.contactNote).values({
      id: noteId,
      organizationId: session.organizationId,
      contactId: id,
      body: body.data.body,
      source: "manual",
      createdBy: session.userId,
      createdAt,
    });
    await tx
      .update(schema.contact)
      .set({ notes: body.data.body, updatedAt: createdAt })
      .where(and(
        scoped(schema.contact.organizationId, session.organizationId),
        eq(schema.contact.id, id)
      ));
  });

  return Response.json({
    note: { id: noteId, body: body.data.body, source: "manual", createdBy: session.userId, createdAt },
  }, { status: 201 });
});
