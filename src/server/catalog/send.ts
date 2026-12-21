import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { channelLabel, capabilitiesFor, supportsOutboundMedia } from "@/server/channels/capabilities";
import type { Channel } from "@/lib/channels";
import { renderProductShare } from "@/server/ai/product-card";

/**
 * Envía la ficha de un producto (sin la cantidad de piezas) a una conversación.
 *
 * El canal lo dicta la conversación destino, igual que al enviar una cotización:
 * la ficha siempre sale como TEXTO (≤1000 bytes en Instagram); los canales con
 * soporte de medios reciben además las fotos como adjuntos reales.
 */
export async function sendProductToConversation(
  organizationId: string,
  productId: string,
  conversationId: string
): Promise<{ messageId?: string; warning?: string }> {
  const db = getDb();

  const [product] = await db
    .select()
    .from(schema.catalogProduct)
    .where(
      scoped(
        schema.catalogProduct.organizationId,
        organizationId,
        eq(schema.catalogProduct.id, productId)
      )
    )
    .limit(1);
  if (!product) throw new Error("Producto no encontrado");

  // El chat debe ser real (no de pruebas) y de esta organización.
  const [conversation] = await db
    .select()
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.id, conversationId),
        eq(schema.conversation.isTest, false)
      )
    )
    .limit(1);
  if (!conversation) throw new Error("Ese chat no existe");

  const text = renderProductShare(product, {
    includeWebsiteUrl: conversation.channel !== "instagram",
  });
  const { sendText } = await import("@/server/inbox/send");
  const maxBytes = capabilitiesFor(conversation.channel as Channel).maxTextBytes ?? 4096;
  const warnings: string[] = [];
  let messageId: string | undefined;
  for (const part of chunkText(text, maxBytes)) {
    try {
      const result = await sendText({
        organizationId,
        conversationId,
        text: part,
        humanAgentTagAllowed: true,
      });
      messageId ??= result.messageId;
    } catch {
      warnings.push("una parte de la ficha no llegó");
    }
  }

  const galleryWarning = await shareGallery(organizationId, productId, conversation).catch(() => {
    return "no se pudo completar la galería";
  });
  if (galleryWarning) warnings.push(galleryWarning);

  return {
    messageId,
    ...(warnings.length ? { warning: `No vuelvas a enviar la ficha completa: ${warnings.join("; ")}. Revisa el hilo.` } : {}),
  };
}

function chunkText(text: string, maxBytes: number): string[] {
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const token of text.split(/(\s+)/u)) {
    const bytes = Buffer.byteLength(token);
    if (bytes > maxBytes) {
      if (current.trim()) parts.push(current.trim());
      current = "";
      size = 0;
      for (const char of token) {
        const charBytes = Buffer.byteLength(char);
        if (size + charBytes > maxBytes) {
          parts.push(current);
          current = "";
          size = 0;
        }
        current += char;
        size += charBytes;
      }
      continue;
    }
    if (current && size + bytes > maxBytes) {
      parts.push(current.trim());
      current = "";
      size = 0;
    }
    current += token;
    size += bytes;
  }
  if (current.trim()) parts.push(current.trim());
  return parts.length > 0 ? parts : [text.slice(0, maxBytes)];
}

async function shareGallery(
  organizationId: string,
  productId: string,
  conversation: typeof schema.conversation.$inferSelect
): Promise<string | undefined> {
  let failed = 0;
  if (!supportsOutboundMedia(conversation.channel)) {
    if (conversation.channel === "instagram") {
      const { galleryFilesForChat } = await import("@/server/catalog/images");
      const { sendMediaMessage } = await import("@/server/inbox/send");
      for await (const photo of galleryFilesForChat(organizationId, productId)) {
        if (!photo) {
          failed++;
          continue;
        }
        await sendMediaMessage({
          organizationId,
          conversationId: conversation.id,
          file: photo,
          publicUrl: photo.publicUrl,
          humanAgentTagAllowed: true,
        }).catch((err) => {
          failed++;
          console.error(`[catalogo] no se pudo compartir una foto en ${conversation.id}:`, err);
        });
      }
      return failed ? `${failed} foto(s) no llegaron al chat` : undefined;
    }
    console.info(
      `[catalogo] ficha compartida sin foto: ${channelLabel(conversation.channel)} no admite adjuntos`
    );
    return;
  }
  const { galleryFilesForChat } = await import("@/server/catalog/images");
  const { sendMediaMessage } = await import("@/server/inbox/send");
  for await (const photo of galleryFilesForChat(organizationId, productId)) {
    if (!photo) {
      failed++;
      console.warn(`[catalogo] una foto ya no está en disco (${productId})`);
      continue;
    }
    await sendMediaMessage({
      organizationId,
      conversationId: conversation.id,
      file: photo,
      humanAgentTagAllowed: true,
    }).catch((err) => {
      failed++;
      console.error(`[catalogo] no se pudo compartir una foto en ${conversation.id}:`, err);
    });
  }
  return failed ? `${failed} foto(s) no llegaron al chat` : undefined;
}
