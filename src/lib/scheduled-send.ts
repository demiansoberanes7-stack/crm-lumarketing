import type { Channel } from "@/lib/channels";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { HUMAN_AGENT_WINDOW_MS, replyWindowState } from "@/server/inbox/window";

/**
 * Un canal de chat por campaña (WhatsApp / Instagram / Messenger / TikTok).
 * Email, comentarios y reseñas quedan FUERA: no son canales de envío libre.
 */
export const BROADCAST_CHANNELS = [
  "whatsapp",
  "instagram",
  "messenger",
  "tiktok",
] as const;

/**
 * Un mensaje programado desde la ficha: lo escribe una persona para UN
 * contacto. Sale con el mismo permiso que una respuesta de la Bandeja o
 * «Enviar propiedades» (etiqueta HUMAN_AGENT, hasta 7 días). Una campaña para
 * varias personas nunca lo tiene: Meta puede bloquear la cuenta por eso.
 */
export function isPersonalSend(filters: unknown): boolean {
  const ids = (filters as { contactIds?: unknown } | null)?.contactIds;
  return Array.isArray(ids) && ids.length === 1;
}

/**
 * ¿El texto saldrá a la hora elegida? `false` = quedará en espera hasta que el
 * cliente escriba. WhatsApp por WAHA no tiene ventana.
 */
export function sendsOnTime(
  channel: Channel,
  lastInboundAt: Date | null,
  at: Date,
  provider?: string | null
): boolean {
  if (channel === "whatsapp" && provider === "waha") return true;
  return (
    replyWindowState(lastInboundAt, capabilitiesFor(channel), { allowHumanAgentTag: true }, at) !==
    "closed"
  );
}

/** Hasta cuándo se puede programar texto libre; null = sin límite o sin mensaje del cliente. */
export function sendDeadline(channel: Channel, lastInboundAt: Date | null): Date | null {
  const { windowMs, outsideWindow } = capabilitiesFor(channel);
  if (windowMs === null || !lastInboundAt) return null;
  const span = outsideWindow === "human_agent_tag" ? HUMAN_AGENT_WINDOW_MS : windowMs;
  return new Date(lastInboundAt.getTime() + span);
}
