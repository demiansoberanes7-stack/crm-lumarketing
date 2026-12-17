import type { Channel } from "@/lib/channels";
import {
  getConversation,
  listConversations,
  listMessages,
} from "@/server/inbox/queries";
import { ingestInboundMessage } from "@/server/inbox/ingest";
import { sendText } from "@/server/inbox/send";
import type {
  ConversationQueryGateway,
  InboundIngestGateway,
  MessageSendGateway,
} from "../domain/ports";

export const drizzleConversationQueries: ConversationQueryGateway = {
  list(organizationId, since, channel, access) {
    return listConversations(
      organizationId,
      since,
      channel as Channel | undefined,
      access
    ) as Promise<unknown[]>;
  },
  get(organizationId, conversationId, access) {
    return getConversation(organizationId, conversationId, access) as Promise<unknown | null>;
  },
  messages(organizationId, conversationId, since) {
    return listMessages(organizationId, conversationId, since) as Promise<unknown[]>;
  },
};

export const legacyMessageSendGateway: MessageSendGateway = {
  async sendText(input) {
    const result = await sendText(input);
    return result as { messageId: string };
  },
};

export const legacyInboundIngestGateway: InboundIngestGateway = {
  ingest(input) {
    return ingestInboundMessage(input);
  },
};
