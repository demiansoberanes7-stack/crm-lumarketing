"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useEvents } from "@/components/use-events";

/** Un solo canal en vivo por pestaña: la campana escucha este aviso en vez de abrir otro. */
export const NOTIFICATION_SIGNAL = "lumark:notifications";
/** El Buzón o los canales visibles cambiaron lo que cuenta como sin leer: el menú no espera al siguiente minuto. */
export const MAIL_SIGNAL = "lumark:mail";

/**
 * Total de mensajes sin leer. Lo usan el badge del menú y la campana de la
 * cabecera: suma WhatsApp (`/api/conversations/unread`) y correo
 * (`/api/email/stats`), porque la Bandeja mezcla ambos canales.
 *
 * Devuelve `null` cuando el total no se pudo leer. Un `0` es una afirmación
 * («nadie está esperando»), y con un 500 se leía justo eso: la Bandeja llena
 * y el contador apagado. `null` se pinta como si no hubiera badge.
 *
 * `onAccessChange` avisa si a la persona le quitaron el acceso o le cambiaron el
 * rol. Va aquí para no abrir otra conexión en vivo: esta ya existe en toda la app,
 * y su lectura periódica detecta la baja si el aviso no llegó (equipo dormido).
 */
export function useUnreadCount(onAccessChange?: (change: "removed" | "role") => void): number | null {
  const [unread, setUnread] = useState<number | null>(null);

  const accessRef = useRef(onAccessChange);
  accessRef.current = onAccessChange;
  const roleChangedRef = useRef(false);

  const refetch = useCallback(async () => {
    const [conversaciones, correo] = await Promise.all([
      fetch("/api/conversations/unread").catch(() => null),
      fetch("/api/email/stats").catch(() => null),
    ]);
    if (conversaciones?.status === 401) {
      accessRef.current?.("removed");
      return;
    }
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
    const onVisible = () => {
      if (document.visibilityState === "visible") void refetch();
    };
    const onMail = () => void refetch();
    window.addEventListener(MAIL_SIGNAL, onMail);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(MAIL_SIGNAL, onMail);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refetch]);

  useEvents({
    onMessageNew: () => void refetch(),
    onConversationUpdated: () => void refetch(),
    onConversationDeleted: () => void refetch(),
    onNotification: () => window.dispatchEvent(new Event(NOTIFICATION_SIGNAL)),
    onMemberAccess: ({ change }) => {
      roleChangedRef.current = change === "role";
      accessRef.current?.(change);
    },
    // Quizá ya no hay sesión: la lectura lo confirma con su 401.
    onRejected: () => void refetch(),
    onReconnect: () => {
      void refetch();
      window.dispatchEvent(new Event(NOTIFICATION_SIGNAL));
      // Tras avisar del rol, el servidor corta la conexión. Un segundo cambio en
      // esos segundos no llega, así que al volver se lee el rol vigente.
      if (!roleChangedRef.current) return;
      roleChangedRef.current = false;
      accessRef.current?.("role");
    },
  });

  return unread;
}
