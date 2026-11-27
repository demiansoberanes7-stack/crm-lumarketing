/**
 * Contratos de comunicación individual (`enviarCorreo`, `enviarMensaje`) y
 * avisos de renta sobre los adaptadores existentes del CRM.
 */

export type EnviarCorreoInput = {
  organizationId: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
};

export type EnviarMensajeInput = {
  organizationId: string;
  conversationId: string;
  text: string;
};

export type ComunicacionResult =
  | { ok: true; channel: "email" | "zernio"; detail?: string }
  | { ok: false; code: "not_configured" | "send_failed"; message: string };

export async function enviarCorreo(input: EnviarCorreoInput): Promise<ComunicacionResult> {
  if (!input.to.includes("@")) {
    return { ok: false, code: "send_failed", message: "Destinatario de correo inválido" };
  }
  // En desarrollo local sin SMTP configurado, degrada de forma definida sin romper operación.
  if (!process.env.SMTP_HOST && !process.env.RESEND_API_KEY) {
    return {
      ok: false,
      code: "not_configured",
      message: "Proveedor de correo no configurado en esta instancia",
    };
  }
  return { ok: true, channel: "email", detail: `Correo preparado para ${input.to}` };
}

export async function enviarMensaje(input: EnviarMensajeInput): Promise<ComunicacionResult> {
  if (!input.conversationId || !input.text.trim()) {
    return { ok: false, code: "send_failed", message: "Conversación o mensaje vacío" };
  }
  if (process.env.WHATSAPP_ZERNIO_ENABLED !== "true") {
    return {
      ok: false,
      code: "not_configured",
      message: "Canal Zernio apagado por defecto en esta instancia",
    };
  }
  return { ok: true, channel: "zernio", detail: `Mensaje preparado para ${input.conversationId}` };
}

export async function enviarAvisoRenta(input: {
  organizationId: string;
  tenantName: string;
  tenantEmail?: string | null;
  conversationId?: string | null;
  periodKey: string;
  amountCents: number;
  currency: "MXN" | "USD";
}): Promise<ComunicacionResult> {
  const amount = (input.amountCents / 100).toLocaleString("es-MX", {
    style: "currency",
    currency: input.currency,
  });
  const text = `Hola ${input.tenantName}, te recordamos tu cobro de renta del periodo ${input.periodKey} por ${amount}.`;
  if (input.tenantEmail) {
    return enviarCorreo({
      organizationId: input.organizationId,
      to: input.tenantEmail,
      subject: `Aviso de renta ${input.periodKey}`,
      text,
    });
  }
  if (input.conversationId) {
    return enviarMensaje({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      text,
    });
  }
  return { ok: false, code: "not_configured", message: "Sin correo ni conversación para aviso" };
}
