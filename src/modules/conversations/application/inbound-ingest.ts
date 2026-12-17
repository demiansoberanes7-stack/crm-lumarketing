import type { ResolvedIdentity } from "@/server/inbox/identity";
import type { InboundIngestGateway } from "../domain/ports";
import { legacyInboundIngestGateway } from "../infrastructure/legacy-gateways";

export type InboundMessageRequest = {
  organizationId: string;
  identity: ResolvedIdentity;
  waMessageId: string;
  type: string;
  text: string | null;
  timestamp: string;
  threadRef?: string | null;
  suppressAi?: boolean;
};

export async function ingestInboundConversationMessage(
  request: InboundMessageRequest,
  gateway: InboundIngestGateway = legacyInboundIngestGateway
): Promise<{ conversationId: string; messageId: string } | null> {
  return gateway.ingest(request);
}
