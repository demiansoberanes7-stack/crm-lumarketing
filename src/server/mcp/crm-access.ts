import type { Channel } from "@/lib/channels";
import { canManageTeam } from "@/lib/auth/team-roles";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { getConversation } from "@/server/inbox/queries";
import { isWindowOpenFor } from "@/server/inbox/window";
import type { McpPrincipal } from "@/server/mcp/oauth";
import { McpToolError } from "@/server/mcp/tool-error";

/** El mismo alcance que en la Bandeja: un asesor solo ve lo suyo. */
export const access = (principal: McpPrincipal) => ({ userId: principal.userId, admin: canManageTeam(principal.role) });

/** Los chats de prueba del Laboratorio no salen aquí. */
export async function findConversation(principal: McpPrincipal, conversationId: string) {
  const row = await getConversation(principal.organizationId, conversationId, access(principal));
  if (!row || row.conversation.isTest) throw new McpToolError("No existe esa conversación o no está asignada a ti.");
  return row;
}

/** Desde cuándo y hasta cuándo se puede contestar con texto libre. */
export function replyWindow(channel: Channel, lastInboundAt: Date | null) {
  const { windowMs } = capabilitiesFor(channel);
  if (windowMs === null) return { applies: false, open: true, closes_at: null };
  return {
    applies: true,
    open: isWindowOpenFor(lastInboundAt, windowMs),
    closes_at: lastInboundAt ? new Date(lastInboundAt.getTime() + windowMs).toISOString() : null,
  };
}
