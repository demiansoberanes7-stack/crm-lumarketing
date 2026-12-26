import { EventEmitter } from "node:events";

/**
 * Bus de eventos in-process por organización (contrato sse.md).
 * Publicar SIEMPRE después del commit de BD. Una instancia = un proceso,
 * así que un EventEmitter es suficiente (sin colas externas — Constitución II).
 */

export type MemberAccessChange = "removed" | "role";

export type SseEvent =
  | { type: "waha.session_status"; data: { status: string } }
  | { type: "message.new"; data: { conversationId: string; message: unknown } }
  | {
      type: "message.status";
      data: {
        conversationId: string;
        messageId: string;
        status: string;
        /** Motivo del fallo, presente solo cuando status = "failed". */
        error?: string | null;
      };
    }
  /** El mensaje ya mostrado cambió de contenido (p. ej. terminó su transcripción). */
  | { type: "message.updated"; data: { conversationId: string; message: unknown } }
  | { type: "conversation.updated"; data: { conversation: unknown } }
  | { type: "conversation.deleted"; data: { conversationIds: string[] } }
  /** 015 — algo cambió en la agenda: la pantalla de Citas se refresca sola. */
  | { type: "booking.updated"; data: { bookingId: string } }
  | {
      type: "lab.run";
      data: {
        runId: string;
        status: string;
        progress: { done: number; total: number };
        score?: number | null;
      };
    }
  /** Aviso nuevo o leído de UNA persona; `/api/events` lo filtra por `userId`. */
  | { type: "notification.new"; data: { userId: string } }
  /** A esta persona se le retiró el acceso o se le cambió el rol. Solo se le entrega a ella. */
  | { type: "member.access"; data: { userId: string; change: MemberAccessChange } }
  /** Cambió la publicación de un catálogo de asesor: refetch de vistas. */
  | { type: "catalog.published"; data: { configId: string; userId: string; slug: string; action: string } };

const globalForBus = globalThis as unknown as { __zorroBus?: EventEmitter };

function getBus(): EventEmitter {
  if (!globalForBus.__zorroBus) {
    const bus = new EventEmitter();
    bus.setMaxListeners(200);
    globalForBus.__zorroBus = bus;
  }
  return globalForBus.__zorroBus;
}

export function publish(organizationId: string, event: SseEvent): void {
  getBus().emit(`org:${organizationId}`, event);
}

export function subscribe(
  organizationId: string,
  listener: (event: SseEvent) => void
): () => void {
  const bus = getBus();
  const channel = `org:${organizationId}`;
  bus.on(channel, listener);
  return () => bus.off(channel, listener);
}
