import type { Channel } from "@/lib/channels";
import type { BusinessContext } from "@/lib/tenant/context";
import type { ResolvedIdentity } from "@/server/inbox/identity";

export type ConversationAccess = { userId: string; admin: boolean };

export type ConversationQueryGateway = {
  list(
    organizationId: string,
    since: Date | undefined,
    channel: Channel | undefined,
    access: ConversationAccess | undefined
  ): Promise<unknown[]>;
  get(
    organizationId: string,
    conversationId: string,
    access: ConversationAccess | undefined
  ): Promise<unknown | null>;
  messages(
    organizationId: string,
    conversationId: string,
    since: Date | undefined
  ): Promise<unknown[]>;
};

export type MessageSendGateway = {
  sendText(input: {
    conversationId: string;
    organizationId: string;
    text: string;
    aiGenerated?: boolean;
    humanAgentTagAllowed?: boolean;
  }): Promise<{ messageId: string }>;
};

export type InboundIngestGateway = {
  ingest(input: {
    organizationId: string;
    identity: ResolvedIdentity;
    waMessageId: string;
    type: string;
    text: string | null;
    timestamp: string;
    threadRef?: string | null;
    suppressAi?: boolean;
  }): Promise<{ conversationId: string; messageId: string } | null>;
};

export type ConversationRequest = {
  ctx: BusinessContext;
  conversationId: string;
};

export type TextSendRequest = ConversationRequest & {
  text: string;
  humanAgentTagAllowed?: boolean;
};
