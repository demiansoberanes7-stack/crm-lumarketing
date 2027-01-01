"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { NOTIFICATION_SIGNAL } from "@/components/use-unread-count";
import { useEffectsOn } from "@/components/effects/context";
import { UndoRing } from "@/components/effects/parts";
import { showIsland } from "@/components/effects/signals";
import { request, type NotificationItem } from "./api";
import { NotificationRow } from "./notification-row";

const REFRESH_MS = 60_000;

/** Campana de la cabecera: contador y últimos avisos. */
export function NotificationCenter() {
  const pathname = usePathname();
  const [unread, setUnread] = useState<number | null>(null);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState<NotificationItem | null>(null);
  const [open, setOpen] = useState(false);
  const effects = useEffectsOn();
  const [ring, setRing] = useState(0);
  /** Último contador visto; null = todavía no carga. */
  const seen = useRef<number | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const result = await request<{ notifications?: NotificationItem[]; unread: number }>(open ? "/api/notifications?limit=10" : "/api/notifications?count=1");
    if (!result.ok) { setError(result.message); return; }
    setError("");
    setUnread(result.data.unread);
    if (result.data.notifications) setItems(result.data.notifications);
    const before = seen.current;
    seen.current = result.data.unread;
    if (!effects || before === null || result.data.unread <= before) return;
    setRing((value) => value + 1);
    // Con la lista abierta el aviso ya se ve.
    if (open || document.visibilityState !== "visible") return;
    const latest = await request<{ notifications?: NotificationItem[] }>("/api/notifications?limit=1&unread=1");
    const item = latest.ok ? latest.data.notifications?.at(0) : undefined;
    if (item) showIsland({ title: item.title, href: item.href });
  }, [open, effects]);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    const timer = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener(NOTIFICATION_SIGNAL, refresh);
    // El celular congela la página en segundo plano: al volver no se espera al siguiente minuto.
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener(NOTIFICATION_SIGNAL, refresh); };
  }, [load]);

  // El número del icono en el celular sigue al de la campana: al leer o borrar, se quita.
  useEffect(() => {
    if (unread === null) return;
    const app = navigator as Navigator & { setAppBadge?: (count: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    void (unread > 0 ? app.setAppBadge?.(unread) : app.clearAppBadge?.())?.catch(() => undefined);
    if (unread === 0 && "serviceWorker" in navigator) void navigator.serviceWorker.getRegistration().then(async (registration) => { for (const notice of await registration?.getNotifications() ?? []) notice.close(); }).catch(() => undefined);
  }, [unread]);

  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    if (!open) { setRemoved(null); return; }
    panel.current?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);

  async function mark(body: { ids?: string[]; all?: boolean; read: boolean }) {
    const result = await request<{ unread: number }>("/api/notifications/read", "POST", body);
    if (!result.ok) { setError(result.message); return; }
    setUnread(result.data.unread);
    seen.current = result.data.unread;
    void load();
  }

  async function remove(item: NotificationItem, dismissed: boolean) {
    if (dismissed) setItems((current) => current?.filter((other) => other.id !== item.id) ?? null);
    const result = await request<{ unread: number }>("/api/notifications/dismiss", "POST", { ids: [item.id], dismissed });
    if (result.ok) { setUnread(result.data.unread); seen.current = result.data.unread; }
    setRemoved(result.ok && dismissed ? item : null);
    // La lectura limpia el error: se muestra después de recargar la lista.
    await load();
    if (!result.ok) setError(result.message);
  }

  const label = unread ? `Notificaciones: ${unread} sin leer` : "Notificaciones";
  return (
    <div ref={container} className="sm:relative" onBlur={(event) => {
      // Al salir con el tabulador el panel no debe quedarse tapando la pantalla.
      if (event.relatedTarget && !container.current?.contains(event.relatedTarget as Node)) setOpen(false);
    }}>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notificaciones"
        className="relative flex min-h-9 min-w-9 items-center justify-center rounded-lg text-text-2 hover:bg-accent hover:text-foreground"
      >
        <Bell key={ring} className={ring ? "fx-ring h-[18px] w-[18px]" : "h-[18px] w-[18px]"} strokeWidth={1.8} />
        {unread ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white ring-2 ring-background">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>
      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label="Notificaciones"
          tabIndex={-1}
          className="absolute inset-x-2 top-full z-50 mt-1 flex max-h-[min(32rem,calc(100dvh-5rem))] flex-col rounded-lg border bg-popover text-foreground shadow-lg outline-none sm:inset-x-auto sm:right-0 sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5">
            <p className="text-sm font-semibold">Notificaciones</p>
            <button type="button" disabled={!items?.some((item) => !item.readAt) && !unread} onClick={() => void mark({ all: true, read: true })}
              className="min-h-10 rounded-md px-2 text-xs font-semibold text-brand-text hover:bg-accent disabled:text-text-3">
              Marcar todo como leído
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {error && <p role="alert" className="p-3 text-sm text-destructive">{error}</p>}
            {removed && <p role="status" className="flex items-center justify-between gap-2 border-b bg-subtle px-3 text-sm"><span className="flex items-center gap-2"><UndoRing key={removed.id} onEnd={() => setRemoved(null)} />Notificación borrada</span><button type="button" className="min-h-11 rounded-md px-2 font-semibold underline underline-offset-4" onClick={() => void remove(removed, false)}>Deshacer</button></p>}
            {items === null ? !error && <p className="p-4 text-sm text-text-2">Cargando…</p>
              : items.length === 0 ? <p className="p-6 text-center text-sm text-text-2">Sin notificaciones. Aquí verás lo que necesite tu atención.</p>
              : <ul>{items.map((item) => (
                  <NotificationRow key={item.id} item={item} onRead={(target, read) => void mark({ ids: [target.id], read })} onDelete={(target) => void remove(target, true)} onOpen={() => setOpen(false)} />
                ))}</ul>}
          </div>
          <Link href="/notificaciones" onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-center rounded-b-lg border-t text-sm font-semibold hover:bg-accent">
            Ver todas
          </Link>
        </div>
      )}
    </div>
  );
}
