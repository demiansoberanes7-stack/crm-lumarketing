export { conversationsModule } from "./manifest";
export {
  CHANNEL_PREFIXES,
  identityPrefixFor,
  looksLikeChannelIdentity,
  type IdentityChannel,
} from "./domain/channel-identity";
export {
  WINDOW_MS,
  TIKTOK_WINDOW_MS,
  HUMAN_AGENT_WINDOW_MS,
  isWindowOpenFor,
  isHumanAgentWindowOpen,
  replyWindowState,
  type ReplyWindowState,
} from "./domain/reply-window";
export { isStatusUpgrade } from "./domain/message-status";
export {
  listConversationsForActor,
  getConversationForActor,
  listMessagesForActor,
} from "./application/conversation-queries";
export {
  requestTextMessageSend,
  MessageSendDeniedError,
} from "./application/message-send";
export {
  ingestInboundConversationMessage,
  type InboundMessageRequest,
} from "./application/inbound-ingest";
export type {
  ConversationAccess,
  ConversationQueryGateway,
  InboundIngestGateway,
  MessageSendGateway,
  ConversationRequest,
  TextSendRequest,
} from "./domain/ports";
export {
  applyStatusUpdate,
  getConversation,
  getOrCreateContact,
  getOrCreateContactByIdentity,
  getOrCreateConversation,
  ingestInboundMessage,
  listConversations,
  listMessages,
  processEchoesValue,
  processMessagesValue,
  reactToInbound,
  SendError,
  sendMediaMessage,
  sendStructured,
  sendTemplate,
  sendText,
  serializeConversation,
  serializeMessage,
  updateConversation,
  WEB_PREFIX,
  resolveIdentity,
  type ResolvedIdentity,
} from "./adapters";
