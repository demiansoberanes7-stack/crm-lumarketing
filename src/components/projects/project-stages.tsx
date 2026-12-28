"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Circle, CircleDot, FileText, RotateCcw } from "lucide-react";
import type { CrmMember } from "@/components/member-picker";
import { taskRequest } from "@/components/tasks/api";
import { TaskRow, type Task, type TaskStep } from "@/components/tasks/task-panel";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";

type StageStatus = "pendiente" | "en_proceso" | "completado";
export type Stage = { key: string; label: string; description: string | null; kind: "project" | "data"; fields: unknown[]; status: StageStatus };

const STAGE = {
  pendiente: { label: "Pendiente", icon: Circle, iconClass: "text-muted-foreground", pill: "bg-subtle text-text-3", box: "" },
  en_proceso: { label: "Activa", icon: CircleDot, iconClass: "text-info", pill: "bg-info-tint text-info", box: "border-info-soft" },
  completado: { label: "Terminada", icon: CheckCircle2, iconClass: "text-success-text", pill: "bg-success-tint text-success-text", box: "border-success-soft" },
} as const;

/** Etapas del proyecto: al tocar una se abren sus tareas ahí mismo. */
export function ProjectStages({ projectId, stages, tasks, members, taskSteps, open, onOpen, focusTaskId, locked, onOpenData, onChanged }: {
  projectId: string;
  stages: Stage[];
  tasks: Task[];
  members: CrmMember[];
  taskSteps: TaskStep[];
  open: string | null;
  onOpen: (key: string | null) => void;
  focusTaskId?: string | null;
  locked: boolean;
  onOpenData?: (index: number) => void;
  onChanged: () => void;
}) {
  if (!stages.length) return <p className="text-sm text-muted-foreground">Sin etapas todavía</p>;
  return (
    <ol className="space-y-2" data-project-stages>
      {stages.map((stage, index) => {
        const look = STAGE[stage.status];
        const own = tasks.filter((task) => task.stepKey === stage.key);
        const done = own.filter((task) => task.estado === "terminado").length;
        const expanded = open === stage.key;
        return (
          <li key={stage.key} className={`rounded-md border ${look.box}`} data-stage-status={stage.status}>
            <button type="button" aria-expanded={expanded} aria-current={stage.status === "en_proceso" ? "step" : undefined} onClick={() => onOpen(expanded ? null : stage.key)} className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-accent">
              <look.icon className={`h-4 w-4 shrink-0 ${look.iconClass}`} aria-hidden />
              <span className="min-w-0 flex-1 break-words font-semibold">{index + 1}. {stage.label}
                {own.length > 0 && <span className="block text-xs font-normal text-text-2">{done} de {own.length} {own.length === 1 ? "tarea terminada" : "tareas terminadas"}</span>}
              </span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${look.pill}`}>{look.label}</span>
              <ChevronDown className={`h-4 w-4 shrink-0 text-text-3 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden />
            </button>
            {expanded && <StagePanel projectId={projectId} stage={stage} tasks={own} members={members} taskSteps={taskSteps} focusTaskId={focusTaskId} locked={locked} onOpenData={onOpenData && (stage.kind === "project" || stage.fields.length > 0) ? () => onOpenData(index) : undefined} onChanged={onChanged} />}
          </li>
        );
      })}
    </ol>
  );
}

function StagePanel({ projectId, stage, tasks, members, taskSteps, focusTaskId, locked, onOpenData, onChanged }: {
  projectId: string; stage: Stage; tasks: Task[]; members: CrmMember[]; taskSteps: TaskStep[]; focusTaskId?: string | null; locked: boolean; onOpenData?: () => void; onChanged: () => void;
}) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Un enlace directo a una tarea abre su etapa y baja hasta ella.
  const panel = useRef<HTMLDivElement>(null);
  const focused = Boolean(focusTaskId && tasks.some((task) => task.id === focusTaskId));
  useEffect(() => { if (focused) panel.current?.scrollIntoView({ block: "start" }); }, [focused]);

  async function send(url: string, method: "POST" | "PATCH", body: object): Promise<boolean> {
    setBusy(true); setError("");
    try {
      await taskRequest(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      onChanged();
      return true;
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se guardó. Intenta de nuevo."); return false; }
    finally { setBusy(false); }
  }
  const setStatus = (status: StageStatus) => send(`/api/projects/${projectId}/steps/${encodeURIComponent(stage.key)}`, "PATCH", { status });
  async function finish() {
    const missing = tasks.filter((task) => task.estado !== "terminado").length;
    if (missing && !(await confirmAction({ title: "¿Terminar la etapa de todos modos?", description: missing === 1 ? "Todavía tiene 1 tarea sin terminar." : `Todavía tiene ${missing} tareas sin terminar.`, confirmLabel: "Terminar etapa" }))) return;
    await setStatus("completado");
  }
  const buttonClass = "min-h-11 md:min-h-8";

  return (
    <div ref={panel} className="scroll-mt-4 space-y-3 border-t p-3" data-stage-panel>
      {stage.description && <p className="text-sm text-text-2">{stage.description}</p>}
      {tasks.length > 0
        ? <ul className="space-y-2" aria-label={`Tareas de ${stage.label}`}>{tasks.map((task) => <TaskRow key={task.id} task={task} members={members} steps={taskSteps} initialExpanded={task.id === focusTaskId} onUpdated={onChanged} />)}</ul>
        : <p className="text-sm text-text-2">Esta etapa no tiene tareas.</p>}
      {!locked && <>
        <form className="flex gap-2" onSubmit={async (event) => {
          event.preventDefault();
          if (title.trim() && await send(`/api/projects/${projectId}/tasks`, "POST", { title: title.trim(), stepKey: stage.key })) setTitle("");
        }}>
          <Input className="h-11 min-w-0 md:h-9" aria-label={`Nueva tarea en ${stage.label}`} placeholder="Nueva tarea" maxLength={PDF_TEXT_LIMITS.taskTitle} value={title} onChange={(event) => setTitle(event.target.value)} />
          <AddButton type="submit" variant="outline" className="h-11 shrink-0 md:h-9" disabled={busy || !title.trim()}>Agregar</AddButton>
        </form>
        <div className="flex flex-wrap gap-2">
          {stage.status === "pendiente" && <Button size="sm" variant="outline" className={buttonClass} disabled={busy} onClick={() => void setStatus("en_proceso")}><CircleDot className="h-4 w-4" /> Activar etapa</Button>}
          {stage.status !== "completado"
            ? <Button size="sm" className={buttonClass} disabled={busy} onClick={() => void finish()}><CheckCircle2 className="h-4 w-4" /> Terminar etapa</Button>
            : <Button size="sm" variant="outline" className={buttonClass} disabled={busy} onClick={() => void setStatus("en_proceso")}><RotateCcw className="h-4 w-4" /> Volver a abrir</Button>}
          {onOpenData && <Button size="sm" variant="ghost" className={buttonClass} onClick={onOpenData}><FileText className="h-4 w-4" /> Datos de la etapa</Button>}
        </div>
      </>}
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    </div>
  );
}
