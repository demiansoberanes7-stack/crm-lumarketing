"use client";

import { useEffect, useRef } from "react";

export type EventHandlers = {
  onMessageNew?: (data: { conversationId: string; message: unknown }) => void;
  onMessageUpdated?: (data: { conversationId: string; message: unknown }) => void;
  onMessageStatus?: (data: {
    conversationId: string;
    messageId: string;
    status: string;
    /** Motivo, presente solo cuando status = "failed". */
    error?: string | null;
  }) => void;
  onConversationUpdated?: (data: { conversation: unknown }) => void;
  onConversationDeleted?: (data: { conversationIds: string[] }) => void;
  onLabRun?: (data: {
    runId: string;
    status: string;
    progress: { done: number; total: number };
    score?: number | null;
  }) => void;
  /** 015 — Algo cambió en la agenda (también cuando agenda la IA). */
  onBookingUpdated?: (data: { bookingId: string }) => void;
  /** Cambió la publicación de un catálogo de asesor. */
  onCatalogPublished?: (data: { configId: string; userId: string; slug: string; action: string }) => void;
  /** Llegó o se leyó un aviso de esta persona. */
  onNotification?: () => void;
  /** A quien mira la pantalla le quitaron el acceso o le cambiaron el rol. */
  onMemberAccess?: (data: { change: "removed" | "role" }) => void;
  /** El servidor rechazó la conexión: sin sesión (401), saturado o reiniciándose. */
  onRejected?: () => void;
  /** Se llama tras RECONECTAR (no en la conexión inicial): catch-up con refetch. */
  onReconnect?: () => void;
};

const RETRY_MIN_MS = 3_000;
const RETRY_MAX_MS = 60_000;

/**
 * Suscripción SSE de la bandeja (contrato sse.md). EventSource reconecta
 * solo si se corta la red, y aquí si el servidor rechaza la conexión; el servidor no garantiza replay, así que al reconectar el consumidor
 * debe refetch con `since=` (onReconnect).
 */
export function useEvents(handlers: EventHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let wait = RETRY_MIN_MS;
    let hadError = false;

    const listen = <T,>(type: string, handler: (data: T) => void) => {
      source.addEventListener(type, (ev) => {
        try {
          handler(JSON.parse((ev as MessageEvent).data) as T);
        } catch {
          // evento malformado: ignorar
        }
      });
    };

    const connect = () => {
      source = new EventSource("/api/events");
      listen("message.new", (d) => handlersRef.current.onMessageNew?.(d as never));
      listen("message.updated", (d) => handlersRef.current.onMessageUpdated?.(d as never));
      listen("message.status", (d) =>
        handlersRef.current.onMessageStatus?.(d as never)
      );
      listen("conversation.updated", (d) =>
        handlersRef.current.onConversationUpdated?.(d as never)
      );
      listen("conversation.deleted", (d) =>
        handlersRef.current.onConversationDeleted?.(d as never)
      );
      listen("lab.run", (d) => handlersRef.current.onLabRun?.(d as never));
      listen("booking.updated", (d) =>
        handlersRef.current.onBookingUpdated?.(d as never)
      );
      listen("catalog.published", (d) =>
        handlersRef.current.onCatalogPublished?.(d as never)
      );
      listen("notification.new", () => handlersRef.current.onNotification?.());
      listen("member.access", (d) =>
        handlersRef.current.onMemberAccess?.(d as never)
      );

      source.onerror = () => {
        hadError = true;
        // Ante un 429 o un 503 (el servidor reiniciándose al publicar) el
        // navegador cierra el canal y ya no insiste: la Bandeja quedaba muda
        // hasta recargar la página.
        if (source.readyState !== EventSource.CLOSED) return;
        handlersRef.current.onRejected?.();
        clearTimeout(retry);
        retry = setTimeout(connect, wait);
        wait = Math.min(wait * 2, RETRY_MAX_MS);
      };
      source.onopen = () => {
        wait = RETRY_MIN_MS;
        if (hadError) {
          hadError = false;
          handlersRef.current.onReconnect?.();
        }
      };
    };
    connect();

    // Al volver a la pantalla o a la red no se agota la espera del reintento.
    const wake = () => {
      if (document.visibilityState !== "visible" || source.readyState !== EventSource.CLOSED) return;
      clearTimeout(retry);
      connect();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);

    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      clearTimeout(retry);
      source.close();
    };
  }, []);
}
