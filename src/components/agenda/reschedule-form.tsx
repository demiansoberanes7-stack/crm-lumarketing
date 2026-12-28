"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hhmm } from "@/lib/agenda/view-model";
import { zonedInputToUtc } from "@/lib/caltodo";
import type { BookingDto, SlotDto } from "@/lib/agenda/dto";

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${minutes / 60} h`;
}

/** Cambia fecha, hora y duración de la MISMA cita; el servidor revisa que no se encime. */
export function RescheduleForm({ booking, timezone, slots, busy, onAct, onDone }: {
  booking: BookingDto;
  timezone: string;
  slots: SlotDto[];
  busy: boolean;
  onAct: (body: Record<string, unknown>) => Promise<boolean>;
  onDone: () => void;
}) {
  const [day, setDay] = useState(booking.dayIso);
  const [start, setStart] = useState(hhmm(booking.startMinutes));
  const [minutes, setMinutes] = useState(booking.durationMinutes);
  const [problem, setProblem] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  // Con llaves: Chrome devuelve una promesa y React la tomaría por la limpieza.
  useEffect(() => { form.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, []);

  const moved = day !== booking.dayIso || start !== hhmm(booking.startMinutes);
  const durations = [...new Set([...DURATIONS, booking.durationMinutes])].sort((a, b) => a - b);
  // Los del día elegido: el que ya no esté libre lo dirá el servidor.
  const free = slots.filter((slot) => slot.dayIso === day && slot.startUtc !== booking.scheduledAtUtc);

  async function save() {
    setProblem(null);
    if (!moved) {
      if (minutes === booking.durationMinutes || await onAct({ action: "update", durationMinutes: minutes })) onDone();
      return;
    }
    // La hora se lee en la ZONA DEL CALENDARIO, igual que en el alta: si se
    // interpretara con la del navegador, la cita llegaría corrida.
    const when = zonedInputToUtc(`${day}T${start}`, timezone);
    if (!when) { setProblem("Esa fecha y hora no se pueden interpretar."); return; }
    if (await onAct({ action: "reschedule", startUtc: when.toISOString(), durationMinutes: minutes })) onDone();
  }

  return (
    <form ref={form} aria-label="Reagendar" className="record-section scroll-my-4 space-y-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="col-span-2 space-y-1">
          <Label htmlFor="res-day">Fecha</Label>
          <Input id="res-day" type="date" required value={day} onChange={(event) => setDay(event.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="res-start">Hora</Label>
          <Input id="res-start" type="time" step={300} required value={start} onChange={(event) => setStart(event.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="res-duration">Duración</Label>
          <select id="res-duration" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
            {durations.map((option) => <option key={option} value={option}>{durationLabel(option)}</option>)}
          </select>
        </div>
      </div>
      {free.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs text-text-2">Horas libres ese día</p>
          <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
            {free.slice(0, 40).map((slot) => (
              <Button key={slot.startUtc} type="button" size="sm" variant="outline" aria-pressed={hhmm(slot.startMinutes) === start} disabled={busy} onClick={() => setStart(hhmm(slot.startMinutes))}>{slot.time}</Button>
            ))}
          </div>
        </div>
      )}
      {problem && <p role="alert" className="text-xs text-danger-text">{problem}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !day || !start}><CalendarClock aria-hidden />{busy ? "Guardando…" : "Guardar horario"}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onDone}>Cerrar</Button>
      </div>
    </form>
  );
}
