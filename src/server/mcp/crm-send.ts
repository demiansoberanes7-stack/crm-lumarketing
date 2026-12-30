import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { SendError, sendTemplate, sendText } from "@/server/inbox/send";
import { findApprovedWhatsappTemplate } from "@/server/whatsapp/templates";
import type { McpPrincipal } from "@/server/mcp/oauth";
import { sendActionError } from "@/server/mcp/actions/send-errors";
import { findConversation, replyWindow } from "@/server/mcp/crm-access";
import { McpToolError } from "@/server/mcp/tool-error";

/** Fallos en los que el proveedor no aceptó el mensaje. */
const NOT_SENT: ReadonlySet<SendError["code"]> = new Set(["sandbox_violation", "not_connected", "reconnect_required", "window_closed", "meta_error"]);

type Sent = { messageId: string; repeated: boolean };

/**
 * Un envío por clave. La fila se aparta antes de llamar al proveedor: dos
 * llamadas a la vez con la misma clave no mandan dos mensajes. Si no se sabe si
 * salió, la clave queda apartada: repetir por si acaso es peor que preguntar.
 */
async function sendOnce(
  principal: McpPrincipal,
  input: { conversation_id: string; idempotency_key: string },
  content: string,
  send: () => Promise<{ messageId: string }>
): Promise<Sent> {
  const db = getDb();
  const S = schema.mcpSentMessage;
  const contentHash = createHash("sha256").update(`${input.conversation_id}\n${content}`).digest("hex");
  const sentId = newId("mcpSent");
  const [reserved] = await db.insert(S).values({
    id: sentId,
    organizationId: principal.organizationId,
    userId: principal.userId,
    clientId: principal.clientId,
    idempotencyKey: input.idempotency_key,
    conversationId: input.conversation_id,
    contentHash,
    status: "sending",
  }).onConflictDoNothing({ target: [S.organizationId, S.userId, S.idempotencyKey] }).returning({ id: S.id });

  if (!reserved) {
    const [previous] = await db.select().from(S)
      .where(scoped(S.organizationId, principal.organizationId, eq(S.userId, principal.userId), eq(S.idempotencyKey, input.idempotency_key)))
      .limit(1);
    if (previous && previous.contentHash !== contentHash) throw new McpToolError("Esa idempotency_key ya se usó con otro mensaje. Usa una nueva para un envío distinto.");
    if (previous?.status === "sent" && previous.messageId) return { messageId: previous.messageId, repeated: true };
    throw new McpToolError("Ese envío sigue en curso o no se pudo confirmar. No lo repitas: revisa la conversación con crm_list_messages antes de intentar otra vez.");
  }

  const mine = scoped(S.organizationId, principal.organizationId, eq(S.id, sentId));
  try {
    const { messageId } = await send();
    await db.update(S).set({ status: "sent", messageId }).where(mine);
    return { messageId, repeated: false };
  } catch (error) {
    if (error instanceof SendError && NOT_SENT.has(error.code) && !/no devolvió/i.test(error.message)) {
      // No salió (sin ID de vuelta no se sabe, y no entra aquí): la misma clave puede volver a usarse cuando se arregle.
      await db.delete(S).where(mine);
      throw new McpToolError(sendActionError(error).message);
    }
    await db.update(S).set({ status: "unknown" }).where(mine);
    console.error("[mcp] envío sin confirmar:", error);
    throw new McpToolError("No se pudo confirmar si el mensaje salió. No lo repitas: revisa la conversación con crm_list_messages antes de intentar otra vez.");
  }
}

async function result(principal: McpPrincipal, conversationId: string, sent: Sent) {
  const [message] = await getDb().select({ status: schema.message.status, createdAt: schema.message.createdAt }).from(schema.message)
    .where(scoped(schema.message.organizationId, principal.organizationId, eq(schema.message.id, sent.messageId)))
    .limit(1);
  return {
    text: sent.repeated ? "Ese mensaje ya se había enviado; no se envió otro." : "Mensaje enviado.",
    data: {
      message_id: sent.messageId,
      conversation_id: conversationId,
      status: message?.status ?? null,
      created_at: message?.createdAt.toISOString() ?? null,
      already_sent: sent.repeated,
      authorized_by: principal.userId,
    },
  };
}

export async function sendCrmText(principal: McpPrincipal, input: { conversation_id: string; text: string; idempotency_key: string }) {
  await findConversation(principal, input.conversation_id);
  const sent = await sendOnce(principal, input, `text\n${input.text}`, async () => {
    // Se lee aquí, después de apartar la clave: así repetir un envío ya hecho
    // contesta lo mismo aunque la ventana se haya cerrado entretanto.
    const { conversation } = await findConversation(principal, input.conversation_id);
    const channel = conversation.channel as Channel;
    // Más estricto que la Bandeja a propósito: fuera de la ventana solo escribe una persona.
    if (!replyWindow(channel, conversation.lastInboundAt).open) {
      throw new SendError("window_closed", channel === "whatsapp"
        ? "La ventana de 24 horas de WhatsApp está cerrada y no se envió nada. Se requiere una plantilla aprobada: usa crm_send_template_message."
        : `La ventana de respuesta de ${CHANNEL_LABEL[channel]} está cerrada y no se envió nada. Hay que esperar a que el cliente escriba.`);
    }
    return sendText({
      conversationId: input.conversation_id,
      organizationId: principal.organizationId,
      text: input.text,
      viaAssistant: true,
    });
  });
  return result(principal, input.conversation_id, sent);
}

export async function sendCrmTemplate(
  principal: McpPrincipal,
  input: { conversation_id: string; template_name: string; language: string; params: string[]; idempotency_key: string }
) {
  const { conversation } = await findConversation(principal, input.conversation_id);
  if (conversation.channel !== "whatsapp") throw new McpToolError("Las plantillas solo se envían por WhatsApp.");
  const template = await findApprovedWhatsappTemplate(principal.organizationId, input.template_name, input.language);
  if (!template || template.status.toUpperCase() !== "APPROVED") {
    throw new McpToolError("No hay una plantilla aprobada con ese nombre e idioma. Usa crm_list_message_templates.");
  }
  if (template.automationIssue || template.headerMediaRequired) {
    throw new McpToolError(`Esa plantilla no se puede enviar desde aquí: ${template.automationIssue ?? "lleva una imagen, video o documento"}.`);
  }
  if (template.variableCount !== input.params.length) {
    throw new McpToolError(`Esa plantilla necesita ${template.variableCount} datos en params y llegaron ${input.params.length}.`);
  }
  const sent = await sendOnce(principal, input, JSON.stringify(["template", input.template_name, input.language, input.params]), () => sendTemplate({
    conversationId: input.conversation_id,
    organizationId: principal.organizationId,
    templateName: template.name,
    templateLanguage: template.language,
    templateParams: input.params,
    templateCategory: template.category,
    templateBody: template.bodyText,
    viaAssistant: true,
  }));
  return result(principal, input.conversation_id, sent);
}
