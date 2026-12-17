import { describe, expect, it, vi } from "vitest";
import type { BusinessContext } from "@/lib/tenant/context";
import { CHANNEL_PREFIXES, looksLikeChannelIdentity } from "@/modules/conversations/domain/channel-identity";
import { HUMAN_AGENT_WINDOW_MS, replyWindowState } from "@/modules/conversations/domain/reply-window";
import { isStatusUpgrade } from "@/modules/conversations/domain/message-status";
import { listConversationsForActor } from "@/modules/conversations/application/conversation-queries";
import { MessageSendDeniedError, requestTextMessageSend } from "@/modules/conversations/application/message-send";
import { ingestInboundConversationMessage } from "@/modules/conversations/application/inbound-ingest";

const ctx = (role: "owner" | "member" = "owner", can = true): BusinessContext => ({
  organizationId: "org_1",
  userId: "user_1",
  role,
  membership: { organizationId: "org_1", role },
  can: () => can,
});

describe("módulo conversaciones — reglas puras", () => {
  it("las identidades por canal no se mezclan", () => {
    expect(CHANNEL_PREFIXES.messenger).toBe("fb:");
    expect(looksLikeChannelIdentity("ig:123", "instagram")).toBe(true);
    expect(looksLikeChannelIdentity("ig:123", "messenger")).toBe(false);
    expect(looksLikeChannelIdentity("525512345678", "whatsapp")).toBe(true);
  });

  it("la ventana respeta agentes humanos y estados monotónicos", () => {
    const now = new Date("2026-12-16T12:00:00Z");
    const inbound = new Date(now.getTime() - (HUMAN_AGENT_WINDOW_MS - 1000));
    expect(replyWindowState(inbound, { windowMs: 86400000, outsideWindow: "human_agent_tag" }, { allowHumanAgentTag: false }, now)).toBe("closed");
    expect(replyWindowState(inbound, { windowMs: 86400000, outsideWindow: "human_agent_tag" }, { allowHumanAgentTag: true }, now)).toBe("human_agent");
    expect(isStatusUpgrade("read", "delivered")).toBe(false);
    expect(isStatusUpgrade("sent", "failed")).toBe(true);
  });
});

describe("interfaces públicas reutilizables", () => {
  it("consulta conversaciones con el alcance del contexto empresarial", async () => {
    const list = vi.fn(async () => [{ id: "conv_1" }]);
    const rows = await listConversationsForActor(ctx("member"), {}, {
      list,
      get: vi.fn(async () => null),
      messages: vi.fn(async () => []),
    } as never);

    expect(rows).toEqual([{ id: "conv_1" }]);
    expect(list).toHaveBeenCalledWith(
      "org_1",
      undefined,
      undefined,
      { userId: "user_1", admin: false }
    );
  });

  it("devuelve vacío cuando el permiso está denegado", async () => {
    const list = vi.fn(async () => [{ id: "conv_1" }]);
    const rows = await listConversationsForActor(ctx("member", false), {}, {
      list,
      get: vi.fn(async () => null),
      messages: vi.fn(async () => []),
    } as never);
    expect(rows).toEqual([]);
    expect(list).not.toHaveBeenCalled();
  });

  it("solicita envíos por el contexto y nunca por el identificador del frontend", async () => {
    const sendText = vi.fn(async () => ({ messageId: "msg_1" }));
    const result = await requestTextMessageSend(
      { ctx: ctx(), conversationId: "conv_1", text: "Hola" },
      { sendText } as never
    );
    expect(result).toEqual({ messageId: "msg_1" });
    expect(sendText).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "org_1",
      conversationId: "conv_1",
      text: "Hola",
      aiGenerated: false,
    }));
  });

  it("rechaza el envío sin permiso centralizado", async () => {
    const sendText = vi.fn(async () => ({ messageId: "msg_1" }));
    await expect(requestTextMessageSend(
      { ctx: ctx("member", false), conversationId: "conv_1", text: "Hola" },
      { sendText } as never
    )).rejects.toBeInstanceOf(MessageSendDeniedError);
    expect(sendText).not.toHaveBeenCalled();
  });

  it("la ingesta delega en el servicio actual sin tocar al agente", async () => {
    const ingest = vi.fn(async () => ({ conversationId: "conv_1", messageId: "msg_1" }));
    const result = await ingestInboundConversationMessage({
      organizationId: "org_1",
      identity: { identity: "525512345678", phone: "525512345678", waUserId: null, profileName: null },
      waMessageId: "wamid.1",
      type: "text",
      text: "Hola",
      timestamp: "2026-12-16T12:00:00Z",
    }, { ingest } as never);
    expect(result?.messageId).toBe("msg_1");
    expect(ingest).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "org_1",
      waMessageId: "wamid.1",
    }));
  });
});
