import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { attachToMessage } from "@/server/assistant/execute";
import { runInicioCommand, type InicioMode } from "@/server/inicio/commands";

export const dynamic = "force-dynamic";

const schemaBody = z.object({
  mode: z.enum(["preguntar", "crear", "analizar", "actuar"]),
  message: z.string().trim().min(1).max(2000),
  conversationId: z.string().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await schemaBody.safeParseAsync(await req.json().catch(() => null));
  if (!body.success) return apiError(422, "invalid_body", "Consulta inválida");
  const db = getDb();
  let conversationId = body.data.conversationId;
  if (conversationId) {
    const [existing] = await db
      .select({ id: schema.copilotConversation.id })
      .from(schema.copilotConversation)
      .where(scoped(
        schema.copilotConversation.organizationId,
        session.organizationId,
        eq(schema.copilotConversation.id, conversationId),
        eq(schema.copilotConversation.userId, session.userId)
      ))
      .limit(1);
    if (!existing) return apiError(404, "not_found", "Conversación no encontrada");
  }

  // Después de comprobar la conversación: un 404 no puede dejar la orden hecha.
  const result = await runInicioCommand(
    session.organizationId,
    session,
    body.data.mode as InicioMode,
    body.data.message
  );

  if (!conversationId) {
    conversationId = newId("copilotConversation");
    await db.insert(schema.copilotConversation).values({
      id: conversationId,
      organizationId: session.organizationId,
      userId: session.userId,
      title: body.data.message.slice(0, 60),
    });
  }

  const replyId = newId("copilotMessage");
  await db.insert(schema.copilotMessage).values([
    {
      id: newId("copilotMessage"),
      organizationId: session.organizationId,
      conversationId,
      role: "user",
      content: body.data.message,
    },
    {
      id: replyId,
      organizationId: session.organizationId,
      conversationId,
      role: "assistant",
      content: result.response,
    },
  ]);
  if (result.proposal) await attachToMessage(session, result.proposal.id, replyId);
  await db
    .update(schema.copilotConversation)
    .set({ updatedAt: new Date() })
    .where(scoped(
      schema.copilotConversation.organizationId,
      session.organizationId,
      eq(schema.copilotConversation.id, conversationId),
      eq(schema.copilotConversation.userId, session.userId)
    ));

  return Response.json({ ...result, conversationId });
});
