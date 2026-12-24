"use client";

import { useCallback, useEffect, useState } from "react";
import { useEvents } from "@/components/use-events";

/** Un solo canal en vivo por pestaña: la campana escucha este aviso en vez de abrir otro. */
export const NOTIFICATION_SIGNAL = "lumark:notifications";

/**
 * Total de mensajes sin leer. Lo usan el badge del menú y la campana de la
 * cabecera: suma WhatsApp (`/api/conversations/unread`) y correo
 * (`/api/email/stats`), porque la Bandeja mezcla ambos canales.
 *
 * Devuelve `null` cuando el total no se pudo leer. Un `0` es una afirmación
 * («nadie está esperando»), y con un 500 se leía justo eso: la Bandeja llena
 * y el contador apagado. `null` se pinta como si no hubiera badge.
 */
export function useUnreadCount(): number | null {
  const [unread, setUnread] = useState<number | null>(null);

  const refetch = useCallback(async () => {
    const [conversaciones, correo] = await Promise.all([
      fetch("/api/conversations/unread").catch(() => null),
      fetch("/api/email/stats").catch(() => null),
    ]);
    const total = await Promise.all([conversaciones, correo].map(async (res) => {
      if (!res?.ok) return null;
      const data = (await res.json().catch(() => null)) as { unread?: number } | null;
      return typeof data?.unread === "number" ? data.unread : null;
    }));
    if (total.every((value) => value === null)) {
      setUnread(null);
      return;
    }
    setUnread(total.reduce<number>((sum, value) => sum + (value ?? 0), 0));
  }, []);

  useEffect(() => {
    void refetch();
    const timer = window.setInterval(() => void refetch(), 60_000);
    return () => window.clearInterval(timer);
  }, [refetch]);

  useEvents({
    onMessageNew: () => void refetch(),
    onConversationUpdated: () => void refetch(),
    onConversationDeleted: () => void refetch(),
    onNotification: () => window.dispatchEvent(new Event(NOTIFICATION_SIGNAL)),
    onReconnect: () => {
      void refetch();
      window.dispatchEvent(new Event(NOTIFICATION_SIGNAL));
    },
  });

  return unread;
}
