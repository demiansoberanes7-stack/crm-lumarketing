"use client";

import { useState } from "react";
import { Clock3, HandCoins, PackageCheck, Plus, Receipt } from "lucide-react";
import { Field, FIELD_CLASS, MoneyInput, SELECT_CLASS } from "@/components/finance/form-dialog";
import type { Task } from "@/components/tasks/task-panel";
import { AddButton } from "@/components/ui/add-button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { RegisterDialog, type RegisterOption } from "@/components/ui/register-options";
import { StepDialog } from "@/components/ui/step-dialog";
import { Textarea } from "@/components/ui/textarea";
import { EXPENSE_KINDS, INCOME_METHODS, matchConcept, type ControlAction } from "@/lib/project-control";
import { cn } from "@/lib/utils";
import { conceptIcon, type Finance } from "./project-money";

type OpenCharge = Finance["openCharges"][number];
type Kind = "horas" | "ingreso" | "gasto" | "entrega";
type FormProps = { tasks: Task[]; busy: boolean; error: string; save: (action: ControlAction) => void; onClose: () => void; onBack: () => void };

const OPTIONS: RegisterOption<Kind>[] = [
  { id: "horas", icon: Clock3, label: "Horas trabajadas", description: "El tiempo que alguien le dedicó." },
  { id: "ingreso", icon: HandCoins, label: "Ingreso", description: "Dinero que te pagaron por este proyecto." },
  { id: "gasto", icon: Receipt, label: "Egreso", description: "Insumos, viáticos, membresías u otro gasto." },
  { id: "entrega", icon: PackageCheck, label: "Entrega al cliente", description: "Algo para que el cliente lo acepte." },
];

type RegisterProps = {
  control: { finance: Pick<Finance, "openCharges" | "expenses"> | null };
  tasks: Task[];
  busy: boolean;
  error: string;
  run: (action: ControlAction) => Promise<boolean>;
};

const isMoney = (id: Kind) => id === "ingreso" || id === "gasto";

/** Un solo botón para horas, ingresos, egresos y entregas; cada uno se llena por pasos. */
export function ProjectRegister(props: RegisterProps) {
  const { menu, open } = useRegister(props, OPTIONS.filter((option) => !isMoney(option.id) || props.control.finance));
  return (
    <section aria-label="Registrar en el proyecto" className="flex flex-wrap items-center justify-between gap-3" data-project-register>
      <h2 className="text-base font-bold">{props.control.finance ? "Horas, dinero y entregas" : "Horas y entregas"}</h2>
      <AddButton className="h-11 md:h-9" onClick={open}>Registrar</AddButton>
      {menu}
    </section>
  );
}

/** Dentro de «Dinero del proyecto»: solo pregunta si es ingreso o egreso. */
export function MoneyRegister(props: RegisterProps) {
  const { menu, open } = useRegister(props, OPTIONS.filter((option) => isMoney(option.id)));
  return <div data-money-register><AddButton variant="outline" className="h-11 w-full md:h-9 md:w-auto" onClick={open}>Agregar movimiento</AddButton>{menu}</div>;
}

function useRegister({ control, tasks, busy, error, run }: RegisterProps, options: RegisterOption<Kind>[]) {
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
  const menu = <>
    {open === "menu" && <RegisterDialog options={options} onPick={show} onClose={() => show(null)} />}
    {open === "horas" && <TimeForm {...form} />}
    {open === "ingreso" && <IncomeForm {...form} charges={control.finance?.openCharges ?? []} />}
    {open === "gasto" && <ExpenseForm {...form} used={control.finance?.expenses.map((item) => item.kind) ?? []} />}
    {open === "entrega" && <DeliveryForm {...form} />}
  </>;
  return { menu, open: () => show("menu") };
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

/** Vacío es hoy; un día elegido se guarda a mediodía, igual que en Balance. */
const dateOf = (value: string) => (value ? new Date(`${value}T12:00:00Z`).toISOString() : undefined);
const centsOf = (value: string) => Math.round(Number(value) * 100);

function IncomeForm({ charges, busy, error, save, onClose, onBack }: FormProps & { charges: OpenCharge[] }) {
  const [form, setForm] = useState({ description: "", chargeId: "", amount: "", method: INCOME_METHODS[0] as (typeof INCOME_METHODS)[number], date: "" });
  const charge = charges.find((item) => item.id === form.chargeId);
  function choose(id: string) {
    const next = charges.find((item) => item.id === id);
    setForm({ ...form, chargeId: id, description: form.description || (next?.concept.slice(0, 120) ?? ""), amount: next ? (next.pendingCents / 100).toFixed(2) : form.amount });
  }
  return (
    <StepDialog
      title="Agregar ingreso" submitLabel="Guardar ingreso" busy={busy} error={error} onClose={onClose} onBack={onBack}
      onSubmit={() => save({ action: "income.add", description: form.description.trim(), method: form.method, amountCents: centsOf(form.amount), date: dateOf(form.date), chargeId: form.chargeId || null })}
      steps={[
        {
          title: "¿Qué te pagaron?",
          check: () => form.description.trim() ? null : "Escribe de qué es el ingreso.",
          content: <>
            {charges.length > 0 && <Field label="¿Es de una cotización?" hint={charge ? "Al guardar, se descuenta de lo que falta por cobrar." : undefined}>
              <select className={SELECT_CLASS} value={form.chargeId} onChange={(event) => choose(event.target.value)}>
                <option value="">No, es un ingreso aparte</option>
                {charges.map((item) => <option key={item.id} value={item.id}>{item.concept}</option>)}
              </select>
            </Field>}
            <Field label="De qué es el ingreso"><Input className={FIELD_CLASS} maxLength={120} placeholder="Ej. Anticipo" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></Field>
          </>,
        },
        {
          title: "¿Cuánto y cómo te pagaron?",
          hint: form.description.trim(),
          check: () => !(Number(form.amount) > 0) ? "Escribe cuánto te pagaron." : charge && centsOf(form.amount) > charge.pendingCents ? "Es más de lo que falta por cobrar de esa cotización." : null,
          content: <>
            <Field label="Monto (MXN)" hint="También suma en el balance general."><MoneyInput label="Monto (MXN)" value={form.amount} onChange={(amount) => setForm({ ...form, amount })} /></Field>
            <Field label="Método de pago">
              <select className={SELECT_CLASS} value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value as typeof form.method })}>{INCOME_METHODS.map((method) => <option key={method}>{method}</option>)}</select>
            </Field>
            <Field label="Día" hint="Si lo dejas vacío, se guarda con la fecha de hoy."><Input type="date" className={FIELD_CLASS} value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></Field>
          </>,
        },
      ]}
    />
  );
}

const OTHER = "";

function ExpenseForm({ used, busy, error, save, onClose, onBack }: FormProps & { used: string[] }) {
  // `null`: sin elegir. Vacío: «Otro», y el nombre se escribe aparte.
  const [form, setForm] = useState({ kind: null as string | null, other: "", description: "", amount: "", date: "" });
  // Los conceptos que ya escribió en este proyecto quedan a la mano.
  const concepts = [...new Set([...EXPENSE_KINDS, ...used.map((kind) => matchConcept(kind, []))])];
  const kind = form.kind === OTHER ? form.other.trim() : form.kind ?? "";
  return (
    <StepDialog
      title="Agregar egreso" submitLabel="Guardar egreso" busy={busy} error={error} onClose={onClose} onBack={onBack}
      onSubmit={() => save({ action: "expense.add", description: form.description.trim() || kind, kind, amountCents: centsOf(form.amount), date: dateOf(form.date) })}
      steps={[
        {
          title: "¿En qué se gastó?",
          check: () => form.kind === null ? "Elige en qué se gastó." : kind ? null : "Escribe el nombre del concepto.",
          content: <>
            <div role="radiogroup" aria-label="Concepto" className="grid grid-cols-2 gap-2">
              {[...concepts, OTHER].map((concept) => {
                const Icon = concept === OTHER ? Plus : conceptIcon(concept);
                const chosen = form.kind === concept;
                return (
                  <button key={concept || "otro"} type="button" role="radio" aria-checked={chosen} onClick={() => setForm({ ...form, kind: concept })} className={cn("flex min-h-12 min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold", chosen ? "border-foreground bg-accent ring-1 ring-foreground" : "bg-card hover:bg-accent")}>
                    <Icon className="h-5 w-5 shrink-0" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{concept || "Otro concepto"}</span>
                  </button>
                );
              })}
            </div>
            {form.kind === OTHER && <Field label="Nombre del concepto"><Input className={FIELD_CLASS} maxLength={40} placeholder="Ej. Permisos" value={form.other} onChange={(event) => setForm({ ...form, other: event.target.value })} /></Field>}
          </>,
        },
        {
          title: "¿Cuánto costó?",
          hint: kind,
          check: () => Number(form.amount) > 0 ? null : "Escribe cuánto costó.",
          content: <>
            <Field label="Monto (MXN)" hint="También suma en el balance general."><MoneyInput label="Monto (MXN)" value={form.amount} onChange={(amount) => setForm({ ...form, amount })} /></Field>
            <Field label="Detalle (opcional)"><Input className={FIELD_CLASS} maxLength={120} placeholder="Ej. Gasolina" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></Field>
            <Field label="Día" hint="Si lo dejas vacío, se guarda con la fecha de hoy."><Input type="date" className={FIELD_CLASS} value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></Field>
          </>,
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
