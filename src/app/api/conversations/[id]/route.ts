import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { publish } from "@/server/events/bus";
import { serializeConversation, getConversation, updateConversation, deleteConversation } from "@/server/inbox/queries";
import { disabledChannelsFor } from "@/server/ai/channel-policy";
import type { Channel } from "@/lib/channels";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  aiEnabled: z.boolean().optional(),
  reactivate: z.boolean().optional(),
  markRead: z.boolean().optional(),
});

type Params = { params: Promise<{ id: string }> };

export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const access = { userId: session.userId, admin: canManageTeam(session.role) };
  const row = await getConversation(session.organizationId, id, access);
  if (!row) return apiError(404, "not_found", "Conversación no encontrada");
  const updated = await updateConversation(session.organizationId, id, body.data);
  if (!updated) return apiError(404, "not_found", "Conversación no encontrada");

  const updatedRow = await getConversation(session.organizationId, id, access);
  if (updatedRow) {
    const disabledChannels = await disabledChannelsFor(session.organizationId);
    const dto = serializeConversation(
      updatedRow.conversation,
      updatedRow.contact,
      null,
      null,
      !disabledChannels.includes(updatedRow.conversation.channel as Channel)
    );
    publish(session.organizationId, {
      type: "conversation.updated",
      data: { conversation: dto },
    });
    return Response.json({ conversation: dto });
  }
  return Response.json({ conversation: null });
});

/** DELETE — elimina el hilo y sus mensajes sin borrar el contacto del cliente. */
export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const conversationIds = await deleteConversation(session.organizationId, id, {
    userId: session.userId,
    admin: canManageTeam(session.role),
  });
  if (!conversationIds) return apiError(404, "not_found", "Conversación no encontrada");

  publish(session.organizationId, {
    type: "conversation.deleted",
    data: { conversationIds },
  });
  return Response.json({ deleted: true, conversationIds });
});
