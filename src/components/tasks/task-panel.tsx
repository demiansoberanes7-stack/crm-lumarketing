"use client";
import { useState } from "react";
import Link from "next/link";
import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { dayLabel, daysUntil } from "@/lib/inicio-pending";
import { ContactPicker } from "@/components/contact-picker";
import { partyFields, partyId } from "@/lib/party";
import { Button } from "@/components/ui/button";
import { ChoiceField } from "@/components/ui/choice-field";
import { Badge } from "@/components/ui/badge";
import { EditableField } from "@/components/ui/editable-field";
import { DateTile, RecordGrid, RecordHero, RecordIcon } from "@/components/ui/record-sheet";
import { Input } from "@/components/ui/input";
import { LimitedInput, LimitedTextarea } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { MemberPicker, type CrmMember } from "@/components/member-picker";
import { TASK_OUTCOMES, TASK_STATES } from "@/lib/project-contract";
import { TaskControl } from "@/components/projects/project-control";
import { taskRequest } from "./api";

function localDateTimeValue(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export type Task = {
  id: string; projectId: string | null; projectName: string | null; title: string; description: string | null;
  estado: keyof typeof TASK_STATES; assigneeId: string | null; assigneeName: string | null;
  contactId?: string | null; supplierId?: string | null; contactName?: string | null;
  priority: string | null; dueDate: string | null;
  startAt: string | null; endAt: string | null;
  stepKey: string | null;
  createdAt: string; updatedAt: string; archivedAt?: string | null;
  outcome?: keyof typeof TASK_OUTCOMES | null;
};

const SELECT_CLASS = "w-full rounded-md border bg-background p-2 text-sm";

/** La fecha límite es un DÍA guardado a mediodía UTC: con hora mentiría. */
function dueDateLabel(value: string): string {
  return new Date(value).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

export type TaskStep = { key: string; label: string };

/** Alta de una tarea. Las que ya existen se corrigen dato por dato en `TaskRow`. */
export function TaskForm({ projectId, members, steps = [], defaultStep = "", onSaved }: {
  projectId: string | null; members: CrmMember[]; steps?: TaskStep[]; /** Etapa que sale elegida mientras no se escoja otra. */ defaultStep?: string; onSaved: (stepKey: string | null) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [party, setParty] = useState<string | null>(null);
  const [estado, setEstado] = useState<Task["estado"]>("no_empezado");
  const [prioridad, setPrioridad] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [chosenStep, setStepKey] = useState<string | null>(null);
  const stepKey = chosenStep !== null && (chosenStep === "" || steps.some((step) => step.key === chosenStep)) ? chosenStep : defaultStep;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [more, setMore] = useState(false);
  return <form className="space-y-3" onInvalidCapture={() => setMore(true)} onSubmit={async (event) => {
    event.preventDefault();
    if ((startAt && !endAt) || (!startAt && endAt)) { setMore(true); setError("Captura inicio y fin para definir un horario."); return; }
    if (startAt && endAt && new Date(`${endAt}:00.000Z`) <= new Date(`${startAt}:00.000Z`)) { setMore(true); setError("El fin debe ser posterior al inicio."); return; }
    setBusy(true); setError(""); setSaved("");
    try {
      await taskRequest(projectId ? `/api/projects/${projectId}/tasks` : "/api/tareas", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          description: description || null,
          assigneeId,
          ...partyFields(party),
          estado,
          prioridad: prioridad || null,
          dueDate: dueDate ? `${dueDate}T12:00:00.000Z` : null,
          startAt: startAt ? new Date(startAt).toISOString() : null,
          endAt: endAt ? new Date(endAt).toISOString() : null,
          stepKey: stepKey || null,
        }),
      });
      setTitle(""); setDescription(""); setParty(null); setDueDate(""); setStartAt(""); setEndAt("");
      setSaved(title.trim()); setMore(false);
      onSaved(stepKey || null);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar la tarea"); }
    finally { setBusy(false); }
  }}>
    <fieldset disabled={busy} className="space-y-3">
      <legend className="mb-3 text-base font-bold">Agregar tarea</legend>
      <label className="block text-sm">Título<LimitedInput required limit={PDF_TEXT_LIMITS.taskTitle} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      {projectId && steps.length > 0 && <label className="block text-sm">Etapa<select className="mt-1 w-full rounded border bg-background p-2 text-base max-md:h-11 md:text-sm" value={stepKey} onChange={(e) => setStepKey(e.target.value)}><option value="">Sin etapa</option>{steps.map((step) => <option key={step.key} value={step.key}>{step.label}</option>)}</select></label>}
      {/* Con el título basta; lo demás se abre solo si hace falta. */}
      <details className="rounded-md border px-3" open={more} onToggle={(event) => setMore(event.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-semibold">Más datos (opcional)<ChevronDown className={`h-4 w-4 shrink-0 text-text-3 transition-transform ${more ? "rotate-180" : ""}`} aria-hidden /></summary>
      <div className="space-y-3 pb-3">
      <label className="block text-sm">Descripción<LimitedTextarea limit={PDF_TEXT_LIMITS.taskDescription} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <ContactPicker label="Contacto (opcional)" value={party} onChange={setParty} disabled={busy} />
      <div className="grid gap-3 sm:grid-cols-2">
        <MemberPicker value={assigneeId} onChange={setAssigneeId} members={members} />
        <div className="block text-sm">Estado<ChoiceField
          label="Estado"
          value={estado}
          onChange={(next) => setEstado(next as Task["estado"])}
          options={Object.entries(TASK_STATES).map(([value, label]) => ({ value, label }))}
          className="mt-1 w-full rounded border bg-background p-2"
        /></div>
        <div className="block text-sm">Prioridad<ChoiceField
          label="Prioridad"
          value={prioridad}
          onChange={(next) => setPrioridad(next)}
          options={[
            { value: "", label: "Sin prioridad" },
            { value: "alta", label: "Alta" },
            { value: "media", label: "Media" },
            { value: "baja", label: "Baja" },
          ]}
          className="mt-1 w-full rounded border bg-background p-2"
        /></div>
        <label className="block text-sm">Fecha límite<Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
        <label className="block text-sm">Inicio<Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} /></label>
        <label className="block text-sm">Fin<Input type="datetime-local" value={endAt} min={startAt || undefined} onChange={(e) => setEndAt(e.target.value)} /></label>
      </div>
      </div>
      </details>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {saved && <p role="status" className="text-sm text-success-text">Tarea guardada: {saved}</p>}
      <div className="flex gap-2"><Button className="h-11 md:h-9" disabled={!title.trim()} type="submit">{busy ? "Guardando…" : "Guardar tarea"}</Button></div>
    </fieldset>
  </form>;
}

export function TaskRow({ task, members, onUpdated, showProject, archived = false, steps = [], initialExpanded = false }: {
  task: Task;
  members: CrmMember[];
  onUpdated: () => void;
  showProject?: boolean;
  archived?: boolean;
  steps?: TaskStep[];
  initialExpanded?: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  const [expanded, setExpanded] = useState(initialExpanded);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const date = (value: string) => new Date(value).toLocaleString("es-MX", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
  async function save(changes?: object): Promise<boolean> {
    setBusy(true); setError("");
    try {
       await taskRequest(task.projectId ? `/api/projects/${task.projectId}/tasks/${task.id}` : `/api/tareas/${task.id}`, { method: changes ? "PATCH" : "DELETE", headers: { "content-type": "application/json" }, body: changes ? JSON.stringify(changes) : undefined });
      setDeleting(false); onUpdated(); return true;
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo actualizar la tarea"); }
    finally { setBusy(false); }
    return false;
  }
  async function finish() {
    if (archived) await save({ archived: false });
    else await save({ ...(task.estado !== "terminado" ? { estado: "terminado" } : {}), archived: true });
    setExpanded(false);
  }
  const overdue = Boolean(task.dueDate) && task.estado !== "terminado"
    && (task.dueDate as string).slice(0, 10) < new Date().toISOString().slice(0, 10);
  const stateTone = task.estado === "terminado"
    ? "bg-success-tint text-success-text"
    : task.estado === "pendiente"
      ? "bg-warning-tint text-warning-text"
      : "bg-info-tint text-info";
  const priorityTone = task.priority === "alta"
    ? "bg-danger-tint text-danger-text"
    : task.priority === "media"
      ? "bg-warning-tint text-warning-text"
      : task.priority === "baja"
        ? "bg-info-tint text-info"
        : "bg-subtle text-text-3";
  const done = task.estado === "terminado";
  const dueText = done ? "Tarea terminada"
    : task.dueDate ? dayLabel(daysUntil(task.dueDate, new Date())).replace(/^./, (letter) => letter.toUpperCase())
      : "Sin fecha límite";
  const summary = [
    task.dueDate && (done ? dueDateLabel(task.dueDate) : dayLabel(daysUntil(task.dueDate, new Date())).replace(/^./, (letter) => letter.toUpperCase())),
    showProject && task.projectName,
    task.contactName,
    task.assigneeName ?? "Sin asignar",
  ].filter(Boolean).join(" · ");
  return <li className={`rounded-2xl border bg-card p-3 shadow-xs ${archived ? "bg-subtle opacity-80" : ""}`} aria-label={`Tarea: ${task.title}`}>
    <div className="flex items-center gap-1">
      {!archived && <button type="button" role="checkbox" aria-checked={done} aria-label={done ? `Volver a abrir «${task.title}»` : `Terminar «${task.title}»`} disabled={busy} onClick={() => void save({ estado: done ? "pendiente" : "terminado" })} className="-my-2 -ml-2 grid h-11 w-11 shrink-0 place-items-center disabled:opacity-50">
        <span className={`grid h-6 w-6 place-items-center rounded-[7px] border-2 ${done ? "border-brand bg-brand text-brand-fg" : "border-border-strong text-transparent"}`}><Check className="h-4 w-4" strokeWidth={3} aria-hidden /></span>
      </button>}
      <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span className="min-w-0 flex-1">
          <span className={`block break-words text-[15px] font-semibold ${done ? "text-muted-foreground line-through" : ""}`}>{task.title}</span>
          <span className={`block text-[13px] ${overdue ? "text-danger-text" : "text-text-2"}`}>{summary}</span>
          {task.priority === "alta" && !done && <span className="mt-1.5 inline-block rounded-full bg-warning-tint px-2.5 py-0.5 text-xs font-semibold text-warning-text md:hidden">Alta</span>}
        </span>
        {task.priority === "alta" && !done && <span className={`shrink-0 max-md:hidden rounded-full px-2 py-0.5 text-xs font-semibold ${priorityTone}`}>Alta</span>}
        <ChevronDown className={`h-4 w-4 shrink-0 text-text-3 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden />
      </button>
    </div>
    <div className={expanded || archived || error || deleting ? "mt-3 space-y-3" : "hidden"}>
    {archived && <div className="flex flex-wrap gap-1.5"><Badge variant="secondary">Archivada</Badge>{task.outcome && <Badge variant={task.outcome === "no_realizada" ? "warning" : "secondary"}>{TASK_OUTCOMES[task.outcome]}</Badge>}</div>}
    {expanded && <div className="space-y-3 border-t pt-3" data-task-record>
      <RecordHero lead={task.dueDate
        ? <DateTile top={new Date(task.dueDate).toLocaleDateString("es-MX", { month: "short", timeZone: "UTC" }).replace(".", "")} day={Number(task.dueDate.slice(8, 10))} tone={overdue ? "danger" : undefined} />
        : <RecordIcon icon={CalendarDays} className="h-12 w-12 rounded-[14px]" />}>
        <p className={`text-base font-bold leading-snug max-md:text-[15px] ${overdue ? "text-danger-text" : ""}`}>{dueText}</p>
        {showProject && (task.projectId
          ? <Link href={`/projects?projectId=${encodeURIComponent(task.projectId)}&taskId=${encodeURIComponent(task.id)}`} className="text-sm underline">{task.projectName}</Link>
          : <span className="text-sm text-muted-foreground">Sin proyecto</span>)}
      </RecordHero>
      <RecordGrid>
        <EditableField label="Descripción" className="col-span-full" value={task.description ?? ""} disabled={busy}
          display={<span className="whitespace-pre-wrap">{task.description || "Sin descripción capturada."}</span>}
          onSave={(description) => save({ description: description.trim() || null })}>
          {(draft, setDraft) => <LimitedTextarea aria-label="Descripción" rows={5} limit={PDF_TEXT_LIMITS.taskDescription} value={draft} onChange={(e) => setDraft(e.target.value)} />}
        </EditableField>
        <EditableField label="Título" className="col-span-full" value={task.title} display={task.title} disabled={busy}
          validate={(draft) => draft.trim() ? null : "La tarea necesita un título."}
          onSave={(title) => save({ title: title.trim() })}>
          {(draft, setDraft) => <LimitedTextarea aria-label="Título" rows={2} limit={PDF_TEXT_LIMITS.taskTitle} value={draft} onChange={(e) => setDraft(e.target.value)} />}
        </EditableField>
        <EditableField<string> label="Estado" value={task.estado} disabled={busy}
          display={<span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${stateTone}`}>{TASK_STATES[task.estado] ?? task.estado}</span>}
          onSave={(estado) => save({ estado })}>
          {(draft, setDraft) => <ChoiceField
            label="Estado"
            value={draft}
            onChange={(next) => setDraft(next)}
            options={Object.entries(TASK_STATES).map(([value, label]) => ({ value, label }))}
          />}
        </EditableField>
        <EditableField label="Responsable" value={task.assigneeId} display={task.assigneeName ?? "Sin asignar"} disabled={busy}
          onSave={(assigneeId) => save({ assigneeId })}>
          {(draft, setDraft) => <MemberPicker label="Elige a la persona" members={members} value={draft} onChange={setDraft} />}
        </EditableField>
        <EditableField label="Contacto" value={partyId({ contactId: task.contactId ?? null, supplierId: task.supplierId })} display={task.contactName ?? "Sin contacto"} disabled={busy}
          onSave={(id) => save(partyFields(id))}>
          {(draft, setDraft) => <ContactPicker label="Elige con quién es" value={draft} selectedContact={draft ? { id: draft, name: task.contactName ?? null } : null} onChange={setDraft} />}
        </EditableField>
        <EditableField label="Prioridad" value={task.priority ?? ""} disabled={busy}
          display={<span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${priorityTone}`}>{task.priority ? task.priority.replace(/^./, (letter) => letter.toUpperCase()) : "Sin definir"}</span>}
          onSave={(prioridad) => save({ prioridad: prioridad || null })}>
          {(draft, setDraft) => <ChoiceField
            label="Prioridad"
            value={draft}
            onChange={(next) => setDraft(next)}
            options={[
              { value: "", label: "Sin prioridad" },
              { value: "alta", label: "Alta" },
              { value: "media", label: "Media" },
              { value: "baja", label: "Baja" },
            ]}
          />}
        </EditableField>
        {task.projectId && steps.length > 0 && <EditableField label="Etapa" value={task.stepKey ?? ""} disabled={busy}
          display={steps.find((step) => step.key === task.stepKey)?.label ?? "Sin etapa"}
          onSave={(stepKey) => save({ stepKey: stepKey || null })}>
          {(draft, setDraft) => <select aria-label="Etapa" className={SELECT_CLASS} value={draft} onChange={(e) => setDraft(e.target.value)}><option value="">Sin etapa</option>{steps.map((step) => <option key={step.key} value={step.key}>{step.label}</option>)}</select>}
        </EditableField>}
        <EditableField label="Fecha límite" value={task.dueDate?.slice(0, 10) ?? ""} disabled={busy}
          display={<span className={`tabular-nums ${overdue ? "font-semibold text-danger-text" : ""}`}>{task.dueDate ? dueDateLabel(task.dueDate) : "Sin fecha"}</span>}
          onSave={(dueDate) => save({ dueDate: dueDate ? `${dueDate}T12:00:00.000Z` : null })}>
          {(draft, setDraft) => <Input aria-label="Fecha límite" type="date" value={draft} onChange={(e) => setDraft(e.target.value)} />}
        </EditableField>
        <EditableField label="Horario" className={task.startAt && task.endAt ? "col-span-full" : undefined} value={{ start: localDateTimeValue(task.startAt), end: localDateTimeValue(task.endAt) }} disabled={busy}
          display={<span className="tabular-nums">{task.startAt && task.endAt ? `${date(task.startAt)} – ${new Date(task.endAt).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}` : "Sin horario"}</span>}
          validate={({ start, end }) => !start && !end ? null : !start || !end ? "Captura inicio y fin, o deja los dos vacíos." : end <= start ? "El fin debe ser posterior al inicio." : null}
          onSave={({ start, end }) => save({ startAt: start ? new Date(start).toISOString() : null, endAt: end ? new Date(end).toISOString() : null })}>
          {(draft, setDraft) => <>
            <label className="block text-xs">Inicio<Input type="datetime-local" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} /></label>
            <label className="block text-xs">Fin<Input type="datetime-local" value={draft.end} min={draft.start || undefined} onChange={(e) => setDraft({ ...draft, end: e.target.value })} /></label>
          </>}
        </EditableField>
      </RecordGrid>
      <TaskControl task={task} />
      <p className="text-xs tabular-nums text-text-2">Creada: {date(task.createdAt)}<br />Última actualización: {date(task.updatedAt)}</p>
      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void finish()}>
          {archived ? "Desarchivar tarea" : task.estado === "terminado" ? "Archivar tarea" : "Marcar finalizada y archivar"}
        </Button>
        <Button size="sm" variant="ghost" className="text-danger-text" disabled={busy} onClick={() => setDeleting(true)}>Eliminar</Button>
      </div>
    </div>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {deleting && <div className="flex flex-wrap items-center gap-2 text-sm"><span>¿Eliminar esta tarea?</span><Button size="sm" variant="destructive" disabled={busy} onClick={() => void save()}>Confirmar eliminación</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => setDeleting(false)}>Cancelar</Button></div>}
    </div>
  </li>;
}
