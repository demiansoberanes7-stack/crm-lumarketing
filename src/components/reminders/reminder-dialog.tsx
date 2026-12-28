"use client";

import { useState } from "react";
import { MemberPicker, type CrmMember } from "@/components/member-picker";
import { taskRequest } from "@/components/tasks/api";
import { ChoiceField } from "@/components/ui/choice-field";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { StepDialog } from "@/components/ui/step-dialog";
import { Textarea } from "@/components/ui/textarea";
import { around, describePlan, REMINDER_LIMITS, REMINDER_REPEATS, reminderMoment, reminderSchema, REPEAT_OPTIONS, type ReminderDto, type ReminderRepeat } from "@/lib/reminders";
import { dayIsoInTz } from "@/lib/time/slots";

/** Alta y edición. `members` solo llega a administración: un asesor se recuerda a sí mismo. */
export function ReminderDialog({ reminder, members, userId, timezone, onClose, onSaved }: {
  reminder: ReminderDto | null;
  members: CrmMember[] | null;
  userId: string;
  timezone: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(reminder?.title ?? "");
  const [notes, setNotes] = useState(reminder?.notes ?? "");
  const [assignedUserId, setAssignedUserId] = useState(reminder ? reminder.assignedUserId : userId);
  const [repeat, setRepeat] = useState<ReminderRepeat>(reminder?.repeat ?? "once");
  const [every, setEvery] = useState(String(reminder?.every ?? 1));
  const [startsOn, setStartsOn] = useState(reminder?.startsOn ?? dayIsoInTz(new Date(), timezone));
  const [atTime, setAtTime] = useState(reminder?.atTime ?? "09:00");
  const [untilTime, setUntilTime] = useState(reminder ? reminder.untilTime ?? "" : "18:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const input = { title, notes, assignedUserId, repeat, every: repeat === "once" ? 1 : Number(every), startsOn, atTime, untilTime: repeat === "hours" ? untilTime : "" };
  const parsed = reminderSchema.safeParse(input);
  const planProblem = parsed.success ? null : parsed.error.issues.find((issue) => issue.path[0] !== "title" && issue.path[0] !== "notes")?.message ?? null;
  const next = parsed.success ? around(parsed.data, timezone, new Date()).next : null;
  const samePlan = reminder !== null && repeat === reminder.repeat && input.every === reminder.every && startsOn === reminder.startsOn && atTime === reminder.atTime && (input.untilTime || null) === reminder.untilTime;
  const unit = REPEAT_OPTIONS[repeat];

  async function save() {
    setBusy(true);
    setError("");
    try {
      await taskRequest(reminder ? `/api/recordatorios/${reminder.id}` : "/api/recordatorios", {
        method: reminder ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
      });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar el recordatorio");
      setBusy(false);
    }
  }

  return (
    <StepDialog
      title={reminder ? "Editar recordatorio" : "Agregar recordatorio"}
      submitLabel="Guardar recordatorio"
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() => void save()}
      steps={[
        {
          title: "¿Qué quieres recordar?",
          check: () => (title.trim() ? null : "Escribe qué quieres recordar."),
          content: <>
            <label className="block text-sm">Recordatorio
              <Input className="mt-1" value={title} maxLength={REMINDER_LIMITS.title} onChange={(event) => setTitle(event.target.value)} placeholder="Ej. Pagar el predial" />
            </label>
            <label className="block text-sm">Notas (opcional)
              <Textarea className="mt-1" rows={3} value={notes} maxLength={REMINDER_LIMITS.notes} onChange={(event) => setNotes(event.target.value)} placeholder="Lo que haga falta tener a la mano" />
            </label>
            {members ? <MemberPicker label="Avisar a" emptyLabel="Elige a una persona" members={members} value={assignedUserId} onChange={setAssignedUserId} /> : null}
          </>,
        },
        {
          title: "¿Cuándo te avisamos?",
          check: () => planProblem ?? (next || samePlan ? null : "Esa fecha y hora ya pasaron. Elige una que falte por llegar."),
          content: <>
            <div className="text-sm">
              <p className="mb-1">Se repite</p>
              <ChoiceField label="Se repite" value={repeat} onChange={(value) => { setRepeat(value as ReminderRepeat); setEvery("1"); }} options={REMINDER_REPEATS.map((value) => ({ value, label: REPEAT_OPTIONS[value].label }))} />
            </div>
            {repeat !== "once" ? (
              <label className="flex flex-wrap items-center gap-2 text-sm">Cada
                <NumberInput aria-label={`Cada cuántas ${unit.many}`} className="w-20 text-center" decimals={0} min={1} max={unit.max} value={every} onValueChange={setEvery} />
                {every === "1" ? unit.one : unit.many}
              </label>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <label className="block min-w-0 text-sm">{repeat === "once" ? "Fecha" : "Empieza el"}
                <Input type="date" className="mt-1" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
              </label>
              <label className="block min-w-0 text-sm">{repeat === "hours" ? "Primera hora" : "Hora"}
                <Input type="time" className="mt-1" value={atTime} onChange={(event) => setAtTime(event.target.value)} />
              </label>
            </div>
            {repeat === "hours" ? (
              <label className="block text-sm">Última hora del día
                <Input type="time" className="mt-1" value={untilTime} onChange={(event) => setUntilTime(event.target.value)} />
                <span className="mt-1 block text-xs text-text-2">Déjala vacía para que avise también de noche.</span>
              </label>
            ) : null}
            {parsed.success && next ? (
              <p data-reminder-preview className="rounded-lg border bg-secondary p-3 text-sm">
                <span className="block font-medium">{describePlan(parsed.data)}</span>
                <span className="block text-text-2">Próximo aviso: {reminderMoment(next, timezone)}</span>
              </p>
            ) : null}
          </>,
        },
      ]}
    />
  );
}
