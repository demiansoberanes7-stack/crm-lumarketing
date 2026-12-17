import { authorizeResource } from "@/lib/auth/resource-access";
import type {
  MessageSendGateway,
  TextSendRequest,
} from "../domain/ports";
import { legacyMessageSendGateway } from "../infrastructure/legacy-gateways";

export class MessageSendDeniedError extends Error {
  readonly code = "forbidden";

  constructor(message = "No tienes permiso para enviar mensajes") {
    super(message);
    this.name = "MessageSendDeniedError";
  }
}

export async function requestTextMessageSend(
  request: TextSendRequest,
  gateway: MessageSendGateway = legacyMessageSendGateway
): Promise<{ messageId: string }> {
  const access = authorizeResource(request.ctx, {
    permission: "conversations:write",
    resource: { organizationId: request.ctx.organizationId },
    deniedMessage: "No tienes permiso para enviar mensajes",
  });
  if (!access.allowed) throw new MessageSendDeniedError(access.message);

  return gateway.sendText({
    conversationId: request.conversationId,
    organizationId: request.ctx.organizationId,
    text: request.text,
    aiGenerated: false,
    humanAgentTagAllowed: request.humanAgentTagAllowed,
  });
}
