"use client";

import { useState } from "react";
import { Clock3, PackageCheck, Receipt } from "lucide-react";
import { Field, FIELD_CLASS, MoneyInput, SELECT_CLASS } from "@/components/finance/form-dialog";
import type { Task } from "@/components/tasks/task-panel";
import { AddButton } from "@/components/ui/add-button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { RegisterDialog, type RegisterOption } from "@/components/ui/register-options";
import { StepDialog } from "@/components/ui/step-dialog";
import { Textarea } from "@/components/ui/textarea";
import { EXPENSE_KINDS, type ControlAction } from "@/lib/project-control";

type Kind = "horas" | "gasto" | "entrega";
type FormProps = { tasks: Task[]; busy: boolean; error: string; save: (action: ControlAction) => void; onClose: () => void; onBack: () => void };

const OPTIONS: RegisterOption<Kind>[] = [
  { id: "horas", icon: Clock3, label: "Horas trabajadas", description: "El tiempo que alguien le dedicó." },
  { id: "gasto", icon: Receipt, label: "Gasto", description: "Dinero que costó este proyecto." },
  { id: "entrega", icon: PackageCheck, label: "Entrega al cliente", description: "Algo para que el cliente lo acepte." },
];

/** Un solo botón para horas, gastos y entregas; cada uno se llena por pasos. */
export function ProjectRegister({ control, tasks, busy, error, run }: {
  control: { finance: unknown };
  tasks: Task[];
  busy: boolean;
  error: string;
  run: (action: ControlAction) => Promise<boolean>;
}) {
  const [open, setOpen] = useState<"menu" | Kind | null>(null);
  // El error del proyecto puede venir de otra acción: aquí solo se enseña el de este registro.
  const [failed, setFailed] = useState(false);
  const show = (next: typeof open) => { setFailed(false); setOpen(next); };
  const form: FormProps = {
    tasks, busy, error: failed ? error : "",
    save: (action) => { setFailed(false); void run(action).then((saved) => { if (saved) show(null); else setFailed(true); }); },
    onClose: () => show(null),
    onBack: () => show("menu"),
  };
  return (
    <section aria-label="Registrar en el proyecto" className="flex flex-wrap items-center justify-between gap-3" data-project-register>
      <h2 className="text-base font-bold">{control.finance ? "Horas, dinero y entregas" : "Horas y entregas"}</h2>
      <AddButton className="h-11 md:h-9" onClick={() => show("menu")}>Registrar</AddButton>
      {open === "menu" && <RegisterDialog options={OPTIONS.filter((option) => option.id !== "gasto" || control.finance)} onPick={show} onClose={() => show(null)} />}
      {open === "horas" && <TimeForm {...form} />}
      {open === "gasto" && <ExpenseForm {...form} />}
      {open === "entrega" && <DeliveryForm {...form} />}
    </section>
  );
}

function TimeForm({ tasks, busy, error, save, onClose, onBack }: FormProps) {
  const [form, setForm] = useState({ hours: "", date: "", taskId: "", note: "" });
  function submit() {
    const minutes = Math.round(Number(form.hours) * 60);
    const date = form.date ? new Date(`${form.date}T12:00:00`) : new Date(Date.now() - minutes * 60_000);
    save({ action: "time.add", taskId: form.taskId || null, minutes, date: date.toISOString(), note: form.note || undefined });
  }
  return (
    <StepDialog title="Agregar horas" submitLabel="Guardar horas" busy={busy} error={error} onSubmit={submit} onClose={onClose} onBack={onBack} steps={[
      {
        title: "¿Cuánto tiempo fue?",
        check: () => Number(form.hours) > 0 ? null : "Escribe cuántas horas fueron.",
        content: <>
          <Field label="Horas"><NumberInput className={FIELD_CLASS} min={0} max={24} value={form.hours} pad={false} placeholder="Ej. 1.5" onValueChange={(hours) => setForm({ ...form, hours })} /></Field>
          <Field label="Día" hint="Si lo dejas vacío, se guarda con la fecha de hoy."><Input type="date" className={FIELD_CLASS} value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></Field>
        </>,
      },
      {
        title: "¿En qué se trabajó?",
        hint: "Puedes guardar sin llenar esto.",
        content: <>
          <Field label="Tarea (opcional)">
            <select className={SELECT_CLASS} value={form.taskId} onChange={(event) => setForm({ ...form, taskId: event.target.value })}>
              <option value="">Todo el proyecto</option>
              {tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
            </select>
          </Field>
          <Field label="Qué se hizo (opcional)"><Input className={FIELD_CLASS} maxLength={255} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></Field>
        </>,
      },
    ]} />
  );
}

function ExpenseForm({ busy, error, save, onClose, onBack }: FormProps) {
  const [form, setForm] = useState({ description: "", kind: EXPENSE_KINDS[0] as (typeof EXPENSE_KINDS)[number], amount: "" });
  return (
    <StepDialog
      title="Agregar gasto" submitLabel="Guardar gasto" busy={busy} error={error} onClose={onClose} onBack={onBack}
      onSubmit={() => save({ action: "expense.add", description: form.description.trim(), kind: form.kind, amountCents: Math.round(Number(form.amount) * 100) })}
      steps={[
        {
          title: "¿En qué se gastó?",
          check: () => form.description.trim() ? null : "Escribe en qué se gastó.",
          content: <>
            <Field label="En qué se gastó"><Input className={FIELD_CLASS} maxLength={120} placeholder="Ej. Hospedaje web" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></Field>
            <Field label="Tipo">
              <select className={SELECT_CLASS} value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as typeof form.kind })}>{EXPENSE_KINDS.map((kind) => <option key={kind}>{kind}</option>)}</select>
            </Field>
          </>,
        },
        {
          title: "¿Cuánto costó?",
          hint: form.description.trim(),
          check: () => Number(form.amount) > 0 ? null : "Escribe cuánto costó.",
          content: <Field label="Monto (MXN)" hint="También aparece en Crédito y Balance."><MoneyInput label="Monto (MXN)" value={form.amount} onChange={(amount) => setForm({ ...form, amount })} /></Field>,
        },
      ]}
    />
  );
}

function DeliveryForm({ busy, error, save, onClose, onBack }: FormProps) {
  const [form, setForm] = useState({ title: "", note: "", link: "" });
  return (
    <StepDialog
      title="Agregar entrega" submitLabel="Guardar entrega" busy={busy} error={error} onClose={onClose} onBack={onBack}
      onSubmit={() => save({ action: "delivery.add", title: form.title.trim(), note: form.note.trim() || undefined, link: form.link.trim() || undefined })}
      steps={[
        {
          title: "¿Qué le entregas al cliente?",
          check: () => form.title.trim() ? null : "Escribe qué se entrega.",
          content: <Field label="Qué se entrega"><Input className={FIELD_CLASS} maxLength={255} placeholder="Ej. Primera versión del sitio" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></Field>,
        },
        {
          title: "¿Quieres agregar un mensaje o archivos?",
          hint: "Puedes guardar sin llenar esto.",
          check: () => !form.link.trim() || /^https?:\/\/\S+$/i.test(form.link.trim()) ? null : "El enlace debe empezar con https://",
          content: <>
            <Field label="Mensaje para el cliente (opcional)"><Textarea className="text-base sm:text-sm" rows={3} maxLength={2000} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></Field>
            <Field label="Enlace a los archivos (opcional)"><Input className={FIELD_CLASS} type="url" placeholder="https://" maxLength={1024} value={form.link} onChange={(event) => setForm({ ...form, link: event.target.value })} /></Field>
          </>,
        },
      ]}
    />
  );
}
