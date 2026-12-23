import { advisorId, canAccess } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { describeSendErrorText } from "@/lib/meta/send-errors";
import { getConversation } from "@/server/inbox/queries";
import { sendQuote } from "@/server/quotes/service";

export const dynamic = "force-dynamic";

type _Params = { params: Promise<{ id: string }> };

const sendSchema = z.discriminatedUnion("channel", [
  z.object({
    channel: z.enum(["whatsapp", "instagram", "messenger"]),
    /** 053: chat elegido en el desplegable; opcional (si no, va al del contacto). */
    conversationId: z.string().min(1).max(64).optional(),
  }),
  z.object({
    /** El destino es un hilo del buzón: la API nunca acepta una dirección tecleada. */
    channel: z.literal("email"),
    emailAccountId: z.string().min(1).max(255),
    emailMessageId: z.string().min(1).max(255),
  }),
]);

/** POST — enviar cotización por canal */
export const POST = withPermission("quotes:access", async (session, req: Request, { params }) => {
  const { id } = await params;
  if (!(await canAccess(session, "quote", id))) return apiError(404, "not_found", "Cotización no encontrada");
  const body = await parseBody(req, sendSchema);
  if (!body.ok) return body.response;

  if (body.data.channel !== "email" && body.data.conversationId) {
    const conversation = await getConversation(session.organizationId, body.data.conversationId, { userId: session.userId, admin: !advisorId(session) });
    if (!conversation) return apiError(404, "not_found", "Conversación no encontrada");
  }
  try {
    const result = await sendQuote(session.organizationId, id, body.data, {
      // Envío iniciado por el operador desde el cotizador.
      humanAgentTagAllowed: true,
    });
    return Response.json({ ok: true, ...result });
  } catch (err) {
    const raw = String(err);
    // El guard de ventana de la inbox no trae código de Meta, pero tampoco
    // dice nada útil ("window_closed"): se traduce aparte.
    const message = /window_closed/i.test(raw)
      ? "La ventana de 24 h está cerrada: pide al cliente que responda un mensaje antes de enviar la cotización."
      : describeSendErrorText(raw);
    return apiError(400, "send_failed", message);
  }
});
