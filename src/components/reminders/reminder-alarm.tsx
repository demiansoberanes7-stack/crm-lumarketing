"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlarmClock, BellOff, Check, Clock } from "lucide-react";
import { request } from "@/components/notifications/api";
import { taskRequest } from "@/components/tasks/api";
import { Button } from "@/components/ui/button";
import { showProblem } from "@/components/ui/confirm";
import { NOTIFICATION_SIGNAL } from "@/components/use-unread-count";
import { prepareAlarmSound, startAlarm } from "@/lib/alarm-sound";
import { ALARM, type RingingReminder } from "@/lib/reminder-alarm";

/** Respaldo: con dos procesos, el aviso en vivo puede salir por el otro. */
const REFRESH_MS = 60_000;
/** Al abrir desde el aviso del celular, primero se anota que ya lo vio. */
const RETURN_MS = 1_500;

/** Con el CRM abierto, un recordatorio suena en cualquier pantalla hasta que se atiende. */
export function ReminderAlarm() {
  const [ringing, setRinging] = useState<RingingReminder[]>([]);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    const result = await request<{ reminders: RingingReminder[] }>("/api/recordatorios/sonando");
    if (mine !== turn.current) return;
    if (result.ok) setRinging(result.data.reminders);
  }, []);

  useEffect(() => prepareAlarmSound(), []);
  useEffect(() => {
    let back: number | undefined;
    const now = () => void load();
    const onVisible = () => {
      window.clearTimeout(back);
      if (document.visibilityState === "visible") back = window.setTimeout(now, RETURN_MS);
    };
    back = window.setTimeout(now, RETURN_MS);
    const timer = window.setInterval(now, REFRESH_MS);
    window.addEventListener(NOTIFICATION_SIGNAL, now);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(back);
      window.clearInterval(timer);
      window.removeEventListener(NOTIFICATION_SIGNAL, now);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  // Uno nuevo vuelve a sonar aunque el anterior ya se hubiera callado solo.
  const key = ringing.map((item) => item.notificationId).sort().join();
  useEffect(() => {
    if (!key) return;
    let stop: (() => void) | null = null;
    let closed = false;
    const start = () => { if (!closed) stop = startAlarm(ALARM.soundMinutes * 60_000); };
    if (!navigator.locks) start();
    // Con varias pestañas suena una sola.
    else void navigator.locks.request("crm-alarma", () => new Promise<void>((done) => {
      if (closed) return done();
      start();
      const quiet = stop;
      stop = () => { quiet?.(); done(); };
    })).catch(() => undefined);
    return () => { closed = true; stop?.(); };
  }, [key]);

  if (ringing.length === 0) return null;

  async function attend(run: () => Promise<unknown>) {
    setBusy(true);
    try { await run(); } catch (error) { void showProblem("No se guardó el cambio", error instanceof Error ? error.message : undefined); }
    await load();
    setBusy(false);
  }
  const answer = (item: RingingReminder, action: "hecho" | "posponer") => taskRequest(`/api/recordatorios/${item.id}/estado`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, at: item.at }),
  });
  /** Callarla no espera a la red: aunque falle, el timbre se detiene ya. */
  const silence = () => {
    const ids = ringing.map((item) => item.notificationId);
    turn.current += 1;
    setRinging([]);
    void request("/api/notifications/read", "POST", { ids });
  };

  return (
    <div className="sheet-overlay fixed inset-0 z-[80] flex items-center justify-center bg-overlay p-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="alarma-titulo" data-reminder-alarm className="sheet flex max-h-full w-full max-w-md flex-col overflow-y-auto rounded-2xl border bg-card p-5 shadow-xl outline-none max-md:!pt-6 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand text-brand-fg motion-safe:animate-pulse"><AlarmClock className="h-6 w-6" aria-hidden /></span>
          <h2 id="alarma-titulo" className="min-w-0 flex-1 text-xl font-semibold leading-tight">{ringing.length === 1 ? "Es hora de tu recordatorio" : `Tienes ${ringing.length} recordatorios`}</h2>
        </div>
        <ul className="mt-5 space-y-3">
          {ringing.map((item) => (
            <li key={item.id} data-ringing={item.id} className="rounded-xl border p-4">
              <p className="text-base font-semibold leading-snug [overflow-wrap:anywhere]">{item.title}</p>
              {item.notes ? <p className="mt-1 line-clamp-3 text-sm text-text-2 [overflow-wrap:anywhere]">{item.notes}</p> : null}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button type="button" variant="outline" className="h-12" disabled={busy} onClick={() => void attend(() => answer(item, "posponer"))}><Clock className="h-4 w-4" aria-hidden />En {ALARM.snoozeMinutes} minutos</Button>
                <Button type="button" className="h-12" disabled={busy} onClick={() => void attend(() => answer(item, "hecho"))}><Check className="h-4 w-4" aria-hidden />Hecho</Button>
              </div>
            </li>
          ))}
        </ul>
        <Button type="button" variant="ghost" className="mt-3 h-12 w-full" onClick={silence}><BellOff className="h-4 w-4" aria-hidden />Detener alarma</Button>
      </div>
    </div>
  );
}
