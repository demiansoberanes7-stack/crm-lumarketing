import { authorizationScope } from "@/lib/auth/resource-access";
import type { Channel } from "@/lib/channels";
import type { BusinessContext } from "@/lib/tenant/context";
import type {
  ConversationAccess,
  ConversationQueryGateway,
} from "../domain/ports";
import { drizzleConversationQueries } from "../infrastructure/legacy-gateways";

function accessFor(ctx: BusinessContext): ConversationAccess | null {
  const scope = authorizationScope(ctx, "conversations:read");
  if (scope.mode === "denied") return null;
  return { userId: ctx.userId, admin: scope.mode === "all" };
}

export async function listConversationsForActor(
  ctx: BusinessContext,
  options: { since?: Date; channel?: Channel } = {},
  gateway: ConversationQueryGateway = drizzleConversationQueries
): Promise<unknown[]> {
  const access = accessFor(ctx);
  if (!access) return [];
  return gateway.list(ctx.organizationId, options.since, options.channel, access);
}

export async function getConversationForActor(
  ctx: BusinessContext,
  conversationId: string,
  gateway: ConversationQueryGateway = drizzleConversationQueries
): Promise<unknown | null> {
  const access = accessFor(ctx);
  if (!access) return null;
  return gateway.get(ctx.organizationId, conversationId, access);
}

export async function listMessagesForActor(
  ctx: BusinessContext,
  conversationId: string,
  since?: Date,
  gateway: ConversationQueryGateway = drizzleConversationQueries
): Promise<unknown[]> {
  const access = accessFor(ctx);
  if (!access) return [];
  return gateway.messages(ctx.organizationId, conversationId, since);
}
