"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { Copy, ExternalLink, Lock, Play, Square, Star, Trash2 } from "lucide-react";
import { taskRequest } from "@/components/tasks/api";
import type { Task } from "@/components/tasks/task-panel";
import { AddButton } from "@/components/ui/add-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { InlineField } from "@/components/ui/inline-field";
import { Input } from "@/components/ui/input";
import { DELIVERY_STATUS, hoursLabel, SURVEY_QUESTIONS, tasksProgress, type ControlAction, type DeliveryStatus } from "@/lib/project-control";
import { cn } from "@/lib/utils";
import { ProjectRegister } from "./project-register";
import { ProjectShare, type ProjectShareData } from "./project-share";

type Entry = { id: string; taskId: string | null; userId: string; name: string | null; minutes: number; startedAt: string; note: string | null };
type Finance = {
  agreedCents: number; collectedCents: number; expenseCents: number; laborCents: number; costCents: number; profitCents: number; marginPercent: number | null;
  budgetCents: number | null; availableCents: number | null; hourlyCostCents: number | null; budgetMinutes: number | null; minutes: number; foreignQuotes: number; balanceCents: number;
  incomes: { id: string; description: string; method: string; amountCents: number; at: string; own: boolean }[];
  openCharges: { id: string; concept: string; pendingCents: number }[];
  expenses: { id: string; description: string; kind: string; amountCents: number; at: string }[];
};
type Control = {
  manager: boolean; userId: string; share: ProjectShareData;
  subtasks: { id: string; taskId: string; title: string; done: boolean }[];
  dependencies: { taskId: string; dependsOnId: string }[];
  entries: Entry[];
  running: { projectId: string; projectName: string; taskId: string | null; startedAt: string } | null;
  deliveries: { id: string; title: string; note: string | null; link: string | null; status: DeliveryStatus; createdAt: string; respondedAt: string | null; responderName: string | null; comment: string | null; byClient: boolean; url: string }[];
  survey: (Record<(typeof SURVEY_QUESTIONS)[number]["key"], number> & { comment: string | null; answeredAt: string }) | null;
  finance: Finance | null;
};
type Value = { control: Control | null; tasks: Task[]; busy: boolean; error: string; run: (action: ControlAction) => Promise<boolean>; projectId: string; refresh: () => void };

const Context = createContext<Value | null>(null);
const pesos = (cents: number) => `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const toCents = (text: string) => (text.trim() === "" ? null : Math.round(Number(text) * 100));
const day = (value: string) => new Date(value).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
const selectClass = "h-11 w-full rounded-md border bg-background px-2 text-base md:h-9 md:text-sm";

/** Si la función está apagada el servidor contesta 404 y aquí no se dibuja nada. */
export function ProjectControlProvider({ projectId, tasks, onChanged, children }: { projectId: string; tasks: Task[]; onChanged: () => void; children: React.ReactNode }) {
  const [control, setControl] = useState<Control | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    void fetch(`/api/projects/${projectId}/control`, { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)).then((data: Control | null) => { if (alive) setControl(data); }).catch(() => undefined);
    return () => { alive = false; };
    // Al borrar una tarea se van sus subtareas y dependencias.
  }, [projectId, tasks]);
  const run = useCallback(async (action: ControlAction) => {
    setBusy(true); setError("");
    try {
      const result = await taskRequest<{ control: Control }>(`/api/projects/${projectId}/control`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(action) });
      setControl(result.control);
      return true;
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se guardó. Intenta de nuevo."); return false; }
    finally { setBusy(false); }
  }, [projectId]);
  const value = useMemo(() => ({ control, tasks, busy, error, run, projectId, refresh: onChanged }), [control, tasks, busy, error, run, projectId, onChanged]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** Dentro de cada tarea: subtareas, a qué espera y su cronómetro. */
export function TaskControl({ task }: { task: Task }) {
  const context = useContext(Context);
  const [title, setTitle] = useState("");
  const [problem, setProblem] = useState("");
  if (!context?.control || task.projectId !== context.projectId) return null;
  const { control, tasks, busy, run, projectId, refresh } = context;
  const subtasks = control.subtasks.filter((item) => item.taskId === task.id);
  const waits = control.dependencies.filter((item) => item.taskId === task.id).map((item) => tasks.find((other) => other.id === item.dependsOnId)).filter((item): item is Task => Boolean(item));
  const blocked = waits.some((item) => item.estado !== "terminado") && task.estado !== "terminado";
  const options = tasks.filter((other) => other.id !== task.id && !waits.includes(other));
  const minutes = control.entries.filter((entry) => entry.taskId === task.id).reduce((total, entry) => total + entry.minutes, 0);
  const timing = control.running?.taskId === task.id;

  async function finishAnyway() {
    if (!(await confirmAction({ title: "¿Terminarla de todos modos?", description: "Todavía faltan tareas que van antes.", confirmLabel: "Terminar" }))) return;
    try {
      await taskRequest(`/api/projects/${projectId}/tasks/${task.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ estado: "terminado", ignoreBlocked: true }) });
      refresh();
    } catch (reason) { setProblem(reason instanceof Error ? reason.message : "No se guardó."); }
  }

  return (
    <div className="space-y-4 border-t pt-3" data-task-control>
      {blocked && (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-warning-tint px-3 py-2 text-sm text-warning-text">
          <Lock className="h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1">Espera a: {waits.filter((item) => item.estado !== "terminado").map((item) => item.title).join(", ")}</span>
          {control.manager && <Button size="sm" variant="outline" className="min-h-11 md:min-h-8" onClick={() => void finishAnyway()}>Terminar de todos modos</Button>}
        </div>
      )}
      <section aria-label="Subtareas">
        <h4 className="text-xs font-semibold text-text-2">Subtareas {subtasks.length > 0 && `${subtasks.filter((item) => item.done).length} de ${subtasks.length}`}</h4>
        <ul>
          {subtasks.map((item) => (
            <li key={item.id} className="flex items-center gap-1">
              <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-sm md:min-h-8"><input type="checkbox" className="h-5 w-5 shrink-0" checked={item.done} disabled={busy} onChange={(event) => void run({ action: "subtask.set", id: item.id, done: event.target.checked })} /><span className={cn("min-w-0 break-words", item.done && "text-text-2 line-through")}>{item.title}</span></label>
              <Button size="icon" variant="ghost" className="h-11 w-11 md:h-8 md:w-8" disabled={busy} aria-label={`Quitar ${item.title}`} onClick={() => void run({ action: "subtask.remove", id: item.id })}><Trash2 className="h-4 w-4" /></Button>
            </li>
          ))}
        </ul>
        <form className="mt-1 flex gap-2" onSubmit={async (event) => { event.preventDefault(); if (title.trim() && await run({ action: "subtask.add", taskId: task.id, title: title.trim() })) setTitle(""); }}>
          <Input className="h-11 md:h-9" aria-label="Nueva subtarea" placeholder="Nueva subtarea" maxLength={255} value={title} onChange={(event) => setTitle(event.target.value)} />
          <AddButton type="submit" variant="outline" className="h-11 shrink-0 md:h-9" disabled={busy || !title.trim()}>Agregar</AddButton>
        </form>
      </section>
      <section aria-label="Va después de">
        <h4 className="mb-1 text-xs font-semibold text-text-2">Va después de</h4>
        {waits.map((item) => (
          <div key={item.id} className="flex items-center gap-1 text-sm">
            <span className="min-w-0 flex-1 break-words">{item.title} <span className="text-xs text-text-2">{item.estado === "terminado" ? "terminada" : "falta"}</span></span>
            <Button size="icon" variant="ghost" className="h-11 w-11 md:h-8 md:w-8" disabled={busy} aria-label={`Ya no espera a ${item.title}`} onClick={() => void run({ action: "dependency.remove", taskId: task.id, dependsOnId: item.id })}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        {options.length > 0 && <select aria-label="Elegir la tarea que va antes" className={selectClass} value="" disabled={busy} onChange={(event) => void run({ action: "dependency.add", taskId: task.id, dependsOnId: event.target.value })}><option value="">Elegir la tarea que va antes…</option>{options.map((other) => <option key={other.id} value={other.id}>{other.title}</option>)}</select>}
      </section>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Button size="sm" variant="outline" className="min-h-11 md:min-h-8" disabled={busy || (Boolean(control.running) && !timing)} onClick={() => void run(timing ? { action: "timer.stop" } : { action: "timer.start", taskId: task.id })}>
          {timing ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}{timing ? "Detener cronómetro" : "Iniciar cronómetro"}
        </Button>
        {minutes > 0 && <span className="text-text-2">{hoursLabel(minutes)} registradas</span>}
      </div>
      {(problem || context.error) && <p role="alert" className="text-sm text-danger-text">{problem || context.error}</p>}
    </div>
  );
}

/** Tarjetas del proyecto: horas, dinero y entregas. */
export function ProjectControlCards() {
  const context = useContext(Context);
  if (!context?.control) return null;
  return <>{context.error && <p role="alert" className="text-sm font-medium text-danger-text">{context.error}</p>}<ProjectRegister {...context} control={context.control} /><TimeCard {...context} control={context.control} />{context.control.finance && <MoneyCard {...context} control={context.control} finance={context.control.finance} />}<DeliveryCard {...context} control={context.control} /></>;
}
type CardProps = Value & { control: Control };

function Clock({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const seconds = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const two = (value: number) => String(value).padStart(2, "0");
  return <span className="tabular-nums">{two(Math.floor(seconds / 3600))}:{two(Math.floor(seconds / 60) % 60)}:{two(seconds % 60)}</span>;
}

function TimeCard({ control, tasks, busy, run, projectId }: CardProps) {
  const total = control.entries.reduce((sum, entry) => sum + entry.minutes, 0);
  const people = [...new Set(control.entries.map((entry) => entry.userId))].map((userId) => {
    const own = control.entries.filter((entry) => entry.userId === userId);
    return { userId, name: own[0]!.name ?? "Cuenta eliminada", minutes: own.reduce((sum, entry) => sum + entry.minutes, 0) };
  }).sort((a, b) => b.minutes - a.minutes);
  const budget = control.finance?.budgetMinutes;
  const progress = tasksProgress(tasks, control.subtasks);
  const running = control.running;
  return (
    <Card data-project-time>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <div><CardTitle className="text-sm">Horas trabajadas</CardTitle><p className="mt-1 text-xs text-text-2">{hoursLabel(total)}{budget ? ` de ${hoursLabel(budget)} presupuestadas` : ""} · tareas al {progress}%</p></div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {running ? (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-info-tint px-3 py-2"><span className="min-w-0 flex-1">{running.projectId === projectId ? "Cronómetro" : `Corriendo en ${running.projectName}`} <strong><Clock since={running.startedAt} /></strong></span><Button size="sm" className="min-h-11 md:min-h-8" disabled={busy} onClick={() => void run({ action: "timer.stop" })}><Square className="h-4 w-4" /> Detener</Button></div>
        ) : <Button size="sm" variant="outline" className="min-h-11 md:min-h-8" disabled={busy} onClick={() => void run({ action: "timer.start", taskId: null })}><Play className="h-4 w-4" /> Iniciar cronómetro</Button>}
        {control.manager && people.length > 1 && <ul className="divide-y rounded-md bg-subtle px-3">{people.map((person) => <li key={person.userId} className="flex justify-between gap-2 py-2"><span className="min-w-0 break-words">{person.name}</span><strong className="shrink-0 tabular-nums">{hoursLabel(person.minutes)}</strong></li>)}</ul>}
        {control.entries.length > 0 && (
          <details><summary className="flex min-h-11 cursor-pointer items-center font-semibold md:min-h-8">Ver registros ({control.entries.length})</summary>
            <ul className="divide-y">{control.entries.map((entry) => (
              <li key={entry.id} className="flex items-center gap-2 py-1"><span className="min-w-0 flex-1 break-words"><span className="flex justify-between gap-3 font-semibold"><span className="min-w-0 break-words">{entry.name ?? "Cuenta eliminada"}</span><span className="shrink-0 tabular-nums">{hoursLabel(entry.minutes)}</span></span>
                <DataFields layout="lines" className="mt-0.5" items={[
                  { label: "Día", value: day(entry.startedAt) },
                  entry.taskId && { label: "Tarea", value: tasks.find((task) => task.id === entry.taskId)?.title ?? "Tarea archivada" },
                  entry.note && { label: "Nota", value: entry.note },
                ]} /></span>
                <Button size="icon" variant="ghost" className="h-11 w-11 md:h-8 md:w-8" disabled={busy} aria-label={`Eliminar ${hoursLabel(entry.minutes)} de ${entry.name ?? "cuenta eliminada"}`} onClick={async () => { if (await confirmAction({ title: "¿Eliminar este registro de horas?", confirmLabel: "Eliminar", tone: "danger" })) await run({ action: "time.remove", id: entry.id }); }}><Trash2 className="h-4 w-4" /></Button></li>
            ))}</ul>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

function MoneyCard({ finance, busy, run }: CardProps & { finance: Finance }) {
  const setBudget = async (change: Partial<{ amountCents: number | null; minutes: number | null; hourlyCostCents: number | null }>) => {
    if (!(await run({ action: "budget.set", amountCents: finance.budgetCents, minutes: finance.budgetMinutes, hourlyCostCents: finance.hourlyCostCents, ...change }))) throw new Error("No se guardó. Revisa la cantidad.");
  };
  const rows: [string, number, string?][] = [
    ["Ingresos", finance.collectedCents, "text-success-text"], ["Egresos", finance.expenseCents, "text-danger-text"], ["Saldo", finance.balanceCents, finance.balanceCents < 0 ? "font-bold text-danger-text" : "font-bold"],
  ];
  const plan: [string, number, string?][] = [
    ["Acordado con el cliente", finance.agreedCents], ["Mano de obra (horas)", finance.laborCents], ["Utilidad", finance.profitCents, finance.profitCents < 0 ? "font-bold text-danger-text" : "font-bold text-success-text"],
  ];
  const movements = [
    ...finance.incomes.map((item) => ({ ...item, income: true, note: item.method })),
    ...finance.expenses.map((item) => ({ ...item, income: false, own: true, note: item.kind })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const table = (items: typeof rows) => <dl className="divide-y rounded-md bg-subtle px-3">{items.map(([label, cents, tone]) => <div key={label} className="flex justify-between gap-3 py-2"><dt className="min-w-0">{label}</dt><dd className={cn("shrink-0 tabular-nums", tone)}>{pesos(cents)}</dd></div>)}</dl>;
  async function remove(item: (typeof movements)[number]) {
    if (await confirmAction({ title: `¿Eliminar «${item.description}»?`, description: "También se quita del balance general.", confirmLabel: "Eliminar", tone: "danger" })) await run({ action: item.income ? "income.remove" : "expense.remove", id: item.id });
  }
  return (
    <Card data-project-money>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <div><CardTitle className="text-sm">Dinero del proyecto</CardTitle><p className="mt-1 text-xs text-text-2">Solo lo ve administración{finance.marginPercent !== null && ` · margen ${finance.marginPercent}%`}</p></div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {table(rows)}
        <p className="text-xs text-text-2">Lo que registras aquí también suma en el <Link href="/balance" className="font-semibold underline">balance general</Link>.</p>
        {movements.length > 0
          ? <details open><summary className="flex min-h-11 cursor-pointer items-center font-semibold md:min-h-8">Ingresos y egresos ({movements.length})</summary><ul className="divide-y">{movements.map((item) => (
            <li key={item.id} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1"><span className="flex justify-between gap-3 font-semibold"><span className="min-w-0 break-words">{item.description}</span><span className={cn("shrink-0 tabular-nums", item.income ? "text-success-text" : "text-danger-text")}>{item.income ? "+" : "-"}{pesos(item.amountCents)}</span></span><DataFields layout="lines" className="mt-0.5" items={[{ label: item.income ? "Ingreso" : "Egreso", value: item.note }, { label: "Día", value: day(item.at) }]} /></span>
              {item.own && <Button size="icon" variant="ghost" className="h-11 w-11 shrink-0 md:h-8 md:w-8" disabled={busy} aria-label={`Eliminar ${item.description}`} onClick={() => void remove(item)}><Trash2 className="h-4 w-4" /></Button>}
            </li>
          ))}</ul></details>
          : <p className="text-xs text-text-2">Aún no hay movimientos. Toca «Registrar» para agregar un ingreso o un egreso.</p>}
        {table(plan)}
        {finance.agreedCents === 0 && <p className="text-xs text-text-2">Lo acordado sale de las cotizaciones aceptadas y vinculadas a este proyecto. Aún no hay ninguna.</p>}
        {finance.foreignQuotes > 0 && <p className="text-xs text-warning-text">No se suman {finance.foreignQuotes} cotizaciones en otra moneda.</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <InlineField label="Presupuesto de gasto" kind="money" value={finance.budgetCents === null ? "" : (finance.budgetCents / 100).toFixed(2)} display={finance.budgetCents === null ? null : pesos(finance.budgetCents)} placeholder="Sin definir" onSave={(value) => setBudget({ amountCents: toCents(value) })} />
          <InlineField label="Horas presupuestadas" value={finance.budgetMinutes === null ? "" : String(finance.budgetMinutes / 60)} placeholder="Sin definir" onSave={async (value) => { const hours = value.trim() ? Number(value) : null; if (hours !== null && !(hours >= 0)) throw new Error("Escribe las horas con número."); await setBudget({ minutes: hours === null ? null : Math.round(hours * 60) }); }} />
          <InlineField label="Costo por hora" kind="money" value={finance.hourlyCostCents === null ? "" : (finance.hourlyCostCents / 100).toFixed(2)} display={finance.hourlyCostCents === null ? null : pesos(finance.hourlyCostCents)} placeholder="Sin definir" onSave={(value) => setBudget({ hourlyCostCents: toCents(value) })} />
        </div>
        {finance.availableCents !== null && <p className={cn("font-semibold", finance.availableCents < 0 ? "text-danger-text" : "text-success-text")}>{finance.availableCents < 0 ? `Se pasó del presupuesto por ${pesos(-finance.availableCents)}` : `Quedan ${pesos(finance.availableCents)} del presupuesto`}</p>}
      </CardContent>
    </Card>
  );
}

function DeliveryCard({ control, busy, run }: CardProps) {
  const [copied, setCopied] = useState("");
  return (
    <Card data-project-deliveries>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <div><CardTitle className="text-sm">Entregas al cliente</CardTitle><p className="mt-1 text-xs text-text-2">El cliente abre las ligas sin cuenta. Tú decides cuándo mandarlas.</p></div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <ProjectShare share={control.share} manager={control.manager} busy={busy} run={run} />
        <div className="border-t pt-3"><h3 className="font-semibold">Entregas</h3><p className="text-xs text-text-2">{control.deliveries.length ? "En su enlace, el cliente acepta o pide cambios." : "Sin entregas todavía."}</p></div>
        <ul className="space-y-2">
          {control.deliveries.map((item) => (
            <li key={item.id} className="rounded-lg border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2"><p className="min-w-0 break-words font-semibold">{item.title}</p><Badge variant={item.status === "aceptada" ? "default" : "secondary"}>{DELIVERY_STATUS[item.status]}</Badge></div>
              <p className="text-xs text-text-2">Enviada {day(item.createdAt)}{item.respondedAt && ` · respondió ${item.byClient ? item.responderName : "el equipo, en nombre del cliente,"} ${day(item.respondedAt)}`}</p>
              {item.comment && <p className="mt-1 whitespace-pre-wrap break-words">«{item.comment}»</p>}
              {item.status !== "correcciones" && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" className="min-h-11 md:min-h-8" onClick={() => void navigator.clipboard.writeText(item.url).then(() => setCopied(item.id), () => window.prompt("Copia el enlace", item.url))}><Copy className="h-4 w-4" />{copied === item.id ? "Copiado" : item.status === "aceptada" ? "Copiar enlace de la encuesta" : "Copiar enlace"}</Button>
                  {item.link && <a href={item.link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-semibold hover:bg-accent md:min-h-8"><ExternalLink className="h-4 w-4" /> Archivos</a>}
                  {item.status === "en_revision" && <Button size="sm" variant="ghost" className="min-h-11 md:min-h-8" disabled={busy} onClick={async () => { if (await confirmAction({ title: "¿Registrar que el cliente aceptó?", description: "Quedará anotado que lo registró el equipo, no el cliente.", confirmLabel: "Registrar" })) await run({ action: "delivery.respond", id: item.id, status: "aceptada" }); }}>Registrar aceptación</Button>}
                </div>
              )}
            </li>
          ))}
        </ul>
        {control.survey && (
          <div className="rounded-lg bg-success-tint p-3" data-project-survey>
            <p className="font-semibold text-success-text">Encuesta del cliente</p>
            <ul className="mt-1 space-y-1">{SURVEY_QUESTIONS.map((question) => <li key={question.key} className="flex justify-between gap-2"><span>{question.label}</span><span className="flex items-center gap-1 font-semibold">{control.survey![question.key]} <Star className="h-3.5 w-3.5 fill-current" aria-label="de 5" /></span></li>)}</ul>
            {control.survey.comment && <p className="mt-2 whitespace-pre-wrap break-words">«{control.survey.comment}»</p>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
