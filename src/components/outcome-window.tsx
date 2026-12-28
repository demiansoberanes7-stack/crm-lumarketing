"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, CalendarDays, Check, CircleSlash, FolderCheck, ListTodo, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RecordIcon } from "@/components/ui/record-sheet";
import { RegisterOptions, type RegisterOption } from "@/components/ui/register-options";
import { FOLLOW_UP_PARAM, FOLLOW_UP_SAVED, followUpKey, type FollowUp, type FollowUpAnswer, type FollowUpInput, type FollowUpList } from "@/lib/outcomes";
import { addDaysISO } from "@/lib/time/slots";

const LATER_KEY = "crm.seguimiento.despues";
/** Quien abre el CRM no espera más que esto para ver lo demás. */
const LOAD_TIMEOUT_MS = 6_000;
const REFRESH_EVERY_MS = 60_000;

const OPTIONS: RegisterOption<FollowUpInput["result"]>[] = [
  { id: "hecha", icon: Check, label: "Sí se hizo", description: "Cuenta como realizada." },
  { id: "reagendada", icon: CalendarClock, label: "Se reagenda", description: "Sigue activa con su nueva fecha." },
  { id: "concluida", icon: FolderCheck, label: "Dar por concluida", description: "Ya no hace falta. Se cierra sin contarla como hecha." },
  { id: "no_realizada", icon: CircleSlash, label: "No se realizó", description: "Cuenta como no realizada." },
];

function readLater(): string[] {
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(LATER_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((key): key is string => typeof key === "string") : [];
  } catch {
    return [];
  }
}
function saveLater(keys: string[]): void {
  try { window.sessionStorage.setItem(LATER_KEY, JSON.stringify([...new Set([...readLater(), ...keys])].slice(-200))); } catch { /* Sin almacenamiento volverá a preguntar al entrar. */ }
}

/** Hay algo abierto o alguien está escribiendo: preguntar ahora le quitaría lo que hace. */
const occupied = () => document.querySelector('[aria-modal="true"]') !== null
  || Boolean(document.activeElement?.matches("input, textarea, select, [contenteditable]"));

type Props = {
  /** Ya se sabe si hay algo que preguntar y no hay ventana abierta: puede salir la siguiente. */
  onSettled: () => void;
};

/**
 * Al entrar al CRM pregunta en qué terminaron las citas y tareas vencidas, de
 * una en una. «Dejar para después» las calla en esta pestaña; al abrir el CRM
 * de nuevo, o al tocar un aviso, vuelven a salir.
 */
export function OutcomeWindow(props: Props) {
  return <Suspense fallback={null}><FollowUpWindow {...props} /></Suspense>;
}

function FollowUpWindow({ onSettled }: Props) {
  const router = useRouter();
  const wanted = useSearchParams().get(FOLLOW_UP_PARAM);
  const [items, setItems] = useState<FollowUp[]>([]);
  const [today, setToday] = useState("");
  const [total, setTotal] = useState(0);
  const settle = useRef(onSettled);
  settle.current = onSettled;
  const checkedAt = useRef(0);
  const open = items.length > 0;

  const check = useCallback(async (target: string | null, entering: boolean) => {
    checkedAt.current = Date.now();
    try {
      const response = await fetch("/api/seguimiento", { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS), cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const list = (await response.json()) as FollowUpList;
      const later = new Set(readLater());
      const asked = list.items.filter((item) => item.id === target);
      const rest = list.items.filter((item) => item.id !== target && !later.has(followUpKey(item)));
      // Con un aviso se pregunta primero por lo suyo.
      const next = [...asked, ...rest];
      if (next.length === 0 || (!entering && !target && occupied())) { settle.current(); return; }
      setToday(list.today);
      setTotal(list.total - (list.items.length - next.length));
      setItems(next);
    } catch {
      // Sin red no se estorba: se vuelve a preguntar al regresar al CRM.
      settle.current();
    }
  }, []);

  const entered = useRef(false);
  useEffect(() => {
    if (entered.current && !wanted) return;
    void check(wanted, !entered.current);
    entered.current = true;
    if (!wanted) return;
    const url = new URL(window.location.href);
    url.searchParams.delete(FOLLOW_UP_PARAM);
    router.replace(url.pathname + url.search, { scroll: false });
  }, [wanted, check, router]);

  // En el teléfono la app no se cierra: volver a ella también es entrar.
  useEffect(() => {
    if (open) return;
    const back = () => {
      if (document.visibilityState === "visible" && Date.now() - checkedAt.current >= REFRESH_EVERY_MS) void check(null, false);
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [open, check]);

  const close = useCallback(() => { setItems([]); settle.current(); }, []);
  const next = useCallback(() => {
    setTotal((count) => count - 1);
    setItems((all) => all.slice(1));
    if (items.length <= 1) settle.current();
  }, [items.length]);

  if (!open) return null;
  const item = items[0]!;
  return (
    <FollowUpDialog
      key={followUpKey(item)}
      item={item}
      today={today}
      total={total}
      onAnswered={() => { window.dispatchEvent(new Event(FOLLOW_UP_SAVED)); next(); }}
      onSkip={() => { saveLater([followUpKey(item)]); next(); }}
      onLater={() => { saveLater(items.map(followUpKey)); close(); }}
    />
  );
}

function FollowUpDialog({ item, today, total, onAnswered, onSkip, onLater }: {
  item: FollowUp;
  today: string;
  total: number;
  onAnswered: () => void;
  onSkip: () => void;
  onLater: () => void;
}) {
  const [moving, setMoving] = useState(false);
  const [day, setDay] = useState(() => addDaysISO(today, 1));
  const [time, setTime] = useState(item.time ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [gone, setGone] = useState(false);
  const noun = item.kind === "cita" ? "cita" : "tarea";

  const later = useRef(onLater);
  later.current = onLater;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) later.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy]);

  async function send(answer: FollowUpAnswer) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/seguimiento/${item.kind}/${encodeURIComponent(item.id)}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...answer, at: item.at }),
      });
      if (response.ok) { onAnswered(); return; }
      const failure = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      setGone(failure?.error?.code === "already_updated" || response.status === 404);
      setError(failure?.error?.message ?? "No se pudo guardar. Inténtalo otra vez.");
    } catch {
      setError("Sin conexión. Inténtalo otra vez.");
    }
    setBusy(false);
  }

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="follow-up-title" data-follow-up={item.id} className="sheet max-h-full w-full max-w-md overflow-y-auto rounded-2xl border bg-card p-5 shadow-xl outline-none sm:p-6">
        <div className="sheet-head mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-text-2">{total > 1 ? `Faltan ${total} por actualizar` : "Falta 1 por actualizar"}</p>
            <h2 id="follow-up-title" className="mt-1 text-2xl font-semibold leading-tight tracking-[-0.02em]">{moving ? "¿Para cuándo queda?" : `¿Se hizo esta ${noun}?`}</h2>
          </div>
          <button type="button" aria-label="Cerrar" disabled={busy} onClick={onLater} className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-2 hover:bg-accent">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="mb-4 flex items-start gap-3 rounded-xl bg-subtle p-3.5">
          <RecordIcon icon={item.kind === "cita" ? CalendarDays : ListTodo} />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-3 break-words font-semibold leading-snug">{item.title}</p>
            {item.detail && <p className="truncate text-sm text-text-2">{item.detail}</p>}
            <p className="text-sm text-text-2 first-letter:uppercase">{item.when}</p>
          </div>
        </div>

        {error && <p role="alert" className="mb-3 rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger-text">{error}</p>}

        {gone ? (
          <Button className="h-12 w-full text-base" onClick={onAnswered}>Continuar</Button>
        ) : moving ? (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void send({ result: "reagendada", day, time: item.time === null ? null : time }); }}>
            <div className={item.time === null ? "" : "grid grid-cols-2 gap-2.5"}>
              <div className="min-w-0 space-y-1">
                <Label htmlFor="follow-up-day">Fecha</Label>
                <Input id="follow-up-day" type="date" required min={today} value={day} onChange={(event) => setDay(event.target.value)} />
              </div>
              {item.time !== null && (
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="follow-up-time">Hora</Label>
                  <Input id="follow-up-time" type="time" step={300} required value={time} onChange={(event) => setTime(event.target.value)} />
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="h-12 flex-1 text-base" disabled={busy} onClick={() => { setMoving(false); setError(""); }}>Regresar</Button>
              <Button type="submit" className="h-12 flex-1 text-base" disabled={busy}>{busy ? "Guardando…" : "Guardar fecha"}</Button>
            </div>
          </form>
        ) : (
          <>
            <RegisterOptions options={OPTIONS} disabled={busy} onPick={(result) => { if (result === "reagendada") { setMoving(true); setError(""); } else void send({ result }); }} />
            <div className="mt-4 flex gap-2">
              {total > 1 && <Button variant="outline" className="h-12 flex-1 text-base" disabled={busy} onClick={onSkip}>Saltar esta</Button>}
              <Button variant="outline" className="h-12 flex-1 text-base" disabled={busy} onClick={onLater}>{total > 1 ? "Todas después" : "Dejar para después"}</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
