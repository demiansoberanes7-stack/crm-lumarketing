import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { publish } from "@/server/events/bus";
import { serializeConversation, getConversation, updateConversation } from "@/modules/conversations/public";
import { disabledChannelsFor } from "@/server/ai/channel-policy";
import type { Channel } from "@/lib/channels";
import { authorizeResource, authorizationScope } from "@/lib/auth/resource-access";
import { withBusinessContext } from "@/lib/tenant/request-context";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  aiEnabled: z.boolean().optional(),
  reactivate: z.boolean().optional(),
  markRead: z.boolean().optional(),
});

type Params = { params: Promise<{ id: string }> };

export const PATCH = withBusinessContext("conversations:access", async (tenant, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const readScope = authorizationScope(tenant, "conversations:read");
  const access = { userId: tenant.userId, admin: readScope.mode === "all" };
  const row = await getConversation(tenant.organizationId, id, access);
  if (!row) return apiError(404, "not_found", "Conversación no encontrada");
  const writeAccess = authorizeResource(tenant, {
    permission: "conversations:write",
    resource: {
      organizationId: tenant.organizationId,
      assignedUserId: row.contact?.assignedUserId ?? null,
      createdBy: row.contact?.createdBy ?? null,
    },
  });
  if (!writeAccess.allowed) return apiError(404, "not_found", "Conversación no encontrada");
  const updated = await updateConversation(tenant.organizationId, id, body.data);
  if (!updated) return apiError(404, "not_found", "Conversación no encontrada");

  const updatedRow = await getConversation(tenant.organizationId, id, access);
  if (updatedRow) {
    const disabledChannels = await disabledChannelsFor(tenant.organizationId);
    const dto = serializeConversation(
      updatedRow.conversation,
      updatedRow.contact,
      null,
      null,
      !disabledChannels.includes(updatedRow.conversation.channel as Channel)
    );
    publish(tenant.organizationId, {
      type: "conversation.updated",
      data: { conversation: dto },
    });
    return Response.json({ conversation: dto });
  }
  return Response.json({ conversation: null });
});
