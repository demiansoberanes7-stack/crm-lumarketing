"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { LimitedInput, LimitedTextarea } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { MemberPicker, type CrmMember } from "@/components/member-picker";
import { TASK_STATES } from "@/lib/project-contract";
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
  priority: string | null; dueDate: string | null;
  startAt: string | null; endAt: string | null;
  stepKey: string | null;
  createdAt: string; updatedAt: string; archivedAt?: string | null;
};

export type TaskStep = { key: string; label: string };

export function TaskForm({ projectId, task, members, steps = [], onSaved, onCancel }: {
  projectId: string | null; task?: Task; members: CrmMember[]; steps?: TaskStep[]; onSaved: () => void; onCancel?: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId ?? null);
  const [estado, setEstado] = useState(task?.estado ?? "no_empezado");
  const [prioridad, setPrioridad] = useState(task?.priority ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate?.slice(0, 10) ?? "");
  const [startAt, setStartAt] = useState(localDateTimeValue(task?.startAt));
  const [endAt, setEndAt] = useState(localDateTimeValue(task?.endAt));
  const [stepKey, setStepKey] = useState(task?.stepKey ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <form className="space-y-3 rounded-md border p-3" onSubmit={async (event) => {
    event.preventDefault();
    if ((startAt && !endAt) || (!startAt && endAt)) { setError("Captura inicio y fin para definir un horario."); return; }
    if (startAt && endAt && new Date(`${endAt}:00.000Z`) <= new Date(`${startAt}:00.000Z`)) { setError("El fin debe ser posterior al inicio."); return; }
    setBusy(true); setError("");
    try {
      await taskRequest(projectId ? `/api/projects/${projectId}/tasks${task ? `/${task.id}` : ""}` : `/api/tareas${task ? `/${task.id}` : ""}`, {
        method: task ? "PATCH" : "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          description: description || null,
          assigneeId,
          estado,
          prioridad: prioridad || null,
          dueDate: dueDate ? `${dueDate}T12:00:00.000Z` : null,
          startAt: startAt ? new Date(startAt).toISOString() : null,
          endAt: endAt ? new Date(endAt).toISOString() : null,
          stepKey: stepKey || null,
        }),
      });
      if (!task) { setTitle(""); setDescription(""); setDueDate(""); setStartAt(""); setEndAt(""); }
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar la tarea"); }
    finally { setBusy(false); }
  }}>
    <fieldset disabled={busy} className="space-y-3">
      <legend className="mb-2 font-semibold">{task ? "Editar tarea" : "Nueva tarea"}</legend>
      <label className="block text-sm">Título<LimitedInput required limit={PDF_TEXT_LIMITS.taskTitle} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="block text-sm">Descripción<LimitedTextarea limit={PDF_TEXT_LIMITS.taskDescription} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <MemberPicker value={assigneeId} onChange={setAssigneeId} members={members} />
        <label className="block text-sm">Estado<select className="mt-1 w-full rounded border bg-background p-2" value={estado} onChange={(e) => setEstado(e.target.value as Task["estado"])}>{Object.entries(TASK_STATES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="block text-sm">Prioridad<select className="mt-1 w-full rounded border bg-background p-2" value={prioridad} onChange={(e) => setPrioridad(e.target.value)}><option value="">Sin prioridad</option><option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option></select></label>
        {projectId && <label className="block text-sm">Etapa<select className="mt-1 w-full rounded border bg-background p-2" value={stepKey} onChange={(e) => setStepKey(e.target.value)}><option value="">Sin etapa</option>{steps.map((step) => <option key={step.key} value={step.key}>{step.label}</option>)}</select></label>}
        <label className="block text-sm">Fecha límite<Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
        <label className="block text-sm">Inicio<Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} /></label>
        <label className="block text-sm">Fin<Input type="datetime-local" value={endAt} min={startAt || undefined} onChange={(e) => setEndAt(e.target.value)} /></label>
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex gap-2"><Button disabled={!title.trim()} type="submit">{busy ? "Guardando…" : task ? "Guardar tarea" : "Agregar tarea"}</Button>{onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>}</div>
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
  const [editing, setEditing] = useState(false);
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
  return <li className={`space-y-3 rounded-md border p-3 ${archived ? "bg-subtle opacity-80" : ""}`} aria-label={`Tarea: ${task.title}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${expanded ? "bg-brand text-brand-fg" : "bg-secondary text-muted-foreground"}`}>{expanded ? "−" : "+"}</span>
        <span className={`min-w-0 truncate font-medium ${task.estado === "terminado" ? "text-muted-foreground line-through" : ""}`}>{task.title}</span>
      </button>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(!editing)}>Editar</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDeleting(true)}>Eliminar</Button>
      </div>
    </div>
    {archived && <Badge variant="secondary">Archivada</Badge>}
    {expanded && <div className="space-y-3 rounded-lg border bg-subtle/50 p-4">
      {showProject && (task.projectId
        ? <Link href={`/projects?projectId=${encodeURIComponent(task.projectId)}&taskId=${encodeURIComponent(task.id)}`} className="text-sm underline">{task.projectName}</Link>
        : <span className="text-sm text-muted-foreground">Sin proyecto</span>)}
      <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Descripción</p><p className="whitespace-pre-wrap text-sm">{task.description || "Sin descripción capturada."}</p></div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Estado</p><p className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${stateTone}`}>{TASK_STATES[task.estado] ?? task.estado}</p></div>
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Responsable</p><p className={`mt-1 text-sm font-medium ${task.assigneeName ? "text-info" : "text-text-3"}`}>{task.assigneeName ?? "Sin asignar"}</p></div>
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Prioridad</p><p className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${priorityTone}`}>{task.priority ?? "Sin prioridad"}</p></div>
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Fecha límite</p><p className={`text-sm tabular-nums ${task.dueDate && task.dueDate.slice(0, 10) < new Date().toISOString().slice(0, 10) && task.estado !== "terminado" ? "font-semibold text-danger-text" : "text-text-2"}`}>{task.dueDate ? date(task.dueDate) : "Sin fecha"}</p></div>
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Horario</p><p className="text-sm tabular-nums">{task.startAt && task.endAt ? `${date(task.startAt)} – ${new Date(task.endAt).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}` : "Sin horario"}</p></div>
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Creada</p><p className="text-sm tabular-nums">{date(task.createdAt)}</p></div>
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Última actualización</p><p className="text-sm tabular-nums">{date(task.updatedAt)}</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => void finish()}>
          {archived ? "Desarchivar tarea" : task.estado === "terminado" ? "Archivar tarea" : "Marcar finalizada y archivar"}
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <MemberPicker members={members} disabled={busy} value={task.assigneeId} onChange={(assigneeId) => void save({ assigneeId })} />
        <label className="block text-sm">Estado<select className="mt-1 w-full rounded border bg-background p-2" disabled={busy} value={task.estado} onChange={(e) => void save({ estado: e.target.value })}>{Object.entries(TASK_STATES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {task.projectId && <label className="block text-sm">Etapa<select className="mt-1 w-full rounded border bg-background p-2" disabled={busy} value={task.stepKey ?? ""} onChange={(e) => void save({ stepKey: e.target.value || null })}><option value="">Sin etapa</option>{steps.map((step) => <option key={step.key} value={step.key}>{step.label}</option>)}</select></label>}
      </div>
    </div>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {deleting && <div className="flex flex-wrap items-center gap-2"><span>¿Eliminar esta tarea?</span><Button size="sm" variant="destructive" disabled={busy} onClick={() => void save()}>Confirmar eliminación</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => setDeleting(false)}>Cancelar</Button></div>}
    {editing && <TaskForm task={task} projectId={task.projectId} members={members} steps={steps} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); onUpdated(); }} />}
  </li>;
}
