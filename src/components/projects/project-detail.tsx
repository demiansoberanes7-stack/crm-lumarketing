"use client";

import { useCallback, useEffect, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { Archive, ArchiveRestore, ArrowLeft, CheckCircle2, Circle, FileText, Plus } from "lucide-react";
import { LimitedInput } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useIsPhone } from "@/components/use-is-phone";
import { ProjectRecordFields } from "./project-record-fields";
import { TaskForm, TaskRow, type Task, type TaskStep } from "@/components/tasks/task-panel";
import { ProjectTaskBoard } from "./project-task-board";
import { ProjectControlCards, ProjectControlProvider } from "./project-control";
import { ProjectQuotesCard } from "./project-quotes-card";
import { type CrmMember } from "@/components/member-picker";
import { taskRequest } from "@/components/tasks/api";
import { TASK_STATES } from "@/lib/project-contract";
import { PdfActions } from "@/components/pdf-actions";
import {
  PROJECT_STATUS_BADGE,
  PROJECT_STATUS_LABELS,
  projectTypeLabel,
  type ProjectStatus,
} from "@/lib/project-types";

interface Project {
  id: string; contactId: string | null; supplierId?: string | null; notas: string | null; code: string; name: string;
  projectType: string; projectTypeLabel?: string | null; status: ProjectStatus; avance: number; prioridad: string | null; riesgo: string | null;
  service: string | null; assignedUserId: string | null; stageId: string | null; currentStageIndex: number;
  startDate: string | null; endDate: string | null; archivedAt: string | null;
  stages: { id: string; name: string; position: number }[];
}
interface Report {
  contact: { id: string; name: string | null; phone: string | null } | null;
  supplier: { id: string; name: string } | null;
  stageHistory: { id: string; fromStageName: string | null; toStageName: string; source: string; createdAt: string }[];
}
interface StepView {
  key: string;
  label: string;
  description: string | null;
  kind: "project" | "data";
  position: number;
  status: "pendiente" | "en_proceso" | "completado";
  data: Record<string, unknown>;
  completedAt: string | null;
}

const STEP_LABEL: Record<StepView["status"], string> = {
  pendiente: "Pendiente",
  en_proceso: "Borrador",
  completado: "Completado",
};

export function ProjectDetail({
  projectId,
  taskId,
  onBack,
  onUpdated,
  onOpenWizard,
}: {
  projectId: string;
  taskId?: string | null;
  onBack: () => void;
  onUpdated: () => void;
  onOpenWizard?: (step?: number) => void;
}) {
  const phone = useIsPhone();
  const [project, setProject] = useState<Project | null>(null);
  const [steps, setSteps] = useState<StepView[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<CrmMember[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [newStepLabel, setNewStepLabel] = useState("");
  const [addingStep, setAddingStep] = useState(false);
  const [taskView, setTaskView] = useState<"etapas" | "estados">("etapas");

  const refetch = useCallback(async () => {
    try {
      const [p, s, t, r, m] = await Promise.all([
        taskRequest<{ project: Project }>(`/api/projects/${projectId}`),
        taskRequest<{ steps: StepView[] }>(`/api/projects/${projectId}/steps`),
        taskRequest<{ tasks: Task[] }>(`/api/projects/${projectId}/tasks`),
        taskRequest<{ report: Report }>(`/api/projects/${projectId}/report`),
        taskRequest<{ members: CrmMember[] }>("/api/members"),
      ]);
      setProject(p.project); setSteps(s.steps); setTasks(t.tasks); setReport(r.report); setMembers(m.members);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo cargar el proyecto"); }
  }, [projectId]);
  useEffect(() => { void refetch(); const refresh = () => void refetch(); window.addEventListener("focus", refresh); return () => window.removeEventListener("focus", refresh); }, [refetch]);

  async function handleArchive(archive: boolean) {
    if (!project) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await taskRequest(`/api/projects/${projectId}`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: archive ? "archive" : "unarchive" }),
      });
      await refetch(); onUpdated(); setNotice(archive ? "Proyecto archivado" : "Proyecto desarchivado");
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo archivar/desarchivar"); await refetch(); }
    finally { setBusy(false); }
  }

  async function changeStatus(status: ProjectStatus, okMessage: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      await taskRequest(`/api/projects/${projectId}/status`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      await refetch(); onUpdated(); setNotice(okMessage);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo cambiar el estado"); await refetch(); }
    finally { setBusy(false); }
  }

  async function addStep() {
    const label = newStepLabel.trim();
    if (!label) return;
    setAddingStep(true); setError("");
    try {
      await taskRequest(`/api/projects/${projectId}/steps`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label }),
      });
      setNewStepLabel("");
      await refetch();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo agregar la etapa"); }
    finally { setAddingStep(false); }
  }

  if (!project) return <div className="space-y-3 p-6"><Button variant="outline" onClick={onBack}>Volver a proyectos</Button>{error ? <><p role="alert" className="text-destructive">{error}</p><Button onClick={() => void refetch()}>Reintentar</Button></> : <p role="status">Cargando proyecto…</p>}</div>;

  const typeLabel = projectTypeLabel(project);
  const completedSteps = steps.filter((s) => s.status === "completado").length;
  const firstPending = steps.findIndex((s) => s.status !== "completado");
  const finalized = project.status === "completado" || project.status === "cancelado";
  const completedTasks = tasks.filter((t) => t.estado === "terminado").length;
  const dateFmt = (v: string | null) => (v ? new Date(v).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "—");
  const taskSteps: TaskStep[] = steps.map((step) => ({ key: step.key, label: step.label }));

  return <ProjectControlProvider projectId={projectId} tasks={tasks} onChanged={() => void refetch()}><div className="flex h-full flex-col overflow-y-auto">
    <header className="space-y-3 border-b px-4 py-3 sm:px-6">
      {/* Las etiquetas van en el renglón del código, no junto al título: a su
          lado le dejaban una columna de una palabra por línea en el teléfono. */}
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" className="-ml-2 shrink-0" aria-label="Volver a proyectos" onClick={onBack}><ArrowLeft className="h-4 w-4" /></Button>
        <p className="shrink-0 text-xs text-muted-foreground">{project.code}</p>
        <div className="ml-auto flex min-w-0 flex-wrap justify-end gap-1.5">
          <Badge variant="outline">{typeLabel}</Badge>
          <Badge variant={PROJECT_STATUS_BADGE[project.status] ?? "secondary"}>{PROJECT_STATUS_LABELS[project.status] ?? project.status}</Badge>
        </div>
      </div>
      <div className="min-w-0">
        <h1 className="break-words text-lg font-bold leading-snug sm:text-xl">{project.name}</h1>
        {project.service && <p className="text-sm">{project.service}</p>}
        <DataFields layout="lines" className="mt-1.5" items={[
          report?.supplier && !report.contact?.name ? { label: "Proveedor", value: report.supplier.name } : { label: "Contacto", value: report?.contact?.name ?? "Sin contacto" },
          { label: "Responsable", value: members.find((member) => member.userId === project.assignedUserId)?.name ?? "Sin asignar" },
          { label: "Fechas", value: `${dateFmt(project.startDate)} – ${dateFmt(project.endDate)}` },
        ]} />
        {project.notas && <p className="mt-1 whitespace-pre-line break-words text-xs text-text-2">{project.notas}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <PdfActions url={`/api/projects/${projectId}/pdf`} filename={`${project.code}.pdf`} />
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void handleArchive(!project.archivedAt)}>
          {project.archivedAt ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
          {project.archivedAt ? "Desarchivar" : "Archivar"}
        </Button>
      </div>
    </header>
    <div className="space-y-6 p-4 sm:p-6">
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}

      <ProjectRecordFields
        project={project}
        partyName={report?.contact?.name ?? report?.supplier?.name ?? null}
        members={members}
        onSaved={() => { void refetch(); onUpdated(); }}
      />

      {/* 1. Barra de avance */}
      <Card className="border-info-soft bg-info-tint/30"><CardHeader className="pb-2"><CardTitle className="text-sm text-info">Avance del proyecto</CardTitle></CardHeader><CardContent><div className="flex items-center gap-3"><div role="progressbar" aria-label="Avance del proyecto" aria-valuenow={project.avance} aria-valuemin={0} aria-valuemax={100} className="h-3 flex-1 overflow-hidden rounded-full bg-secondary"><div className="h-full bg-info transition-all" style={{ width: `${project.avance}%` }} /></div><span className="font-semibold tabular-nums text-info">{project.avance}%</span></div>{tasks.length > 0 && <p className="mt-2 text-[13px] text-text-2">{completedTasks} de {tasks.length} {tasks.length === 1 ? "tarea" : "tareas"} · {completedSteps} de {steps.length} etapas</p>}</CardContent></Card>

      {/* 2. Tareas: lista en el teléfono, tablero en pantallas grandes */}
      {phone ? <section aria-label="Tareas del proyecto" className="space-y-3">
        <h2 className="text-base font-bold">Tareas del proyecto</h2>
        {tasks.length ? <ul data-task-list>{tasks.map((task) => <TaskRow key={task.id} task={task} members={members} steps={taskSteps} initialExpanded={task.id === taskId} onUpdated={() => void refetch()} />)}</ul> : <p className="text-sm text-muted-foreground">Sin tareas todavía</p>}
        <Button className="h-11" onClick={() => document.getElementById("nueva-tarea")?.scrollIntoView({ block: "start", behavior: "smooth" })}><Plus className="h-4 w-4" />Agregar tarea</Button>
      </section> : <Card><CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle className="text-sm">Kanban de tareas</CardTitle>
        <div className="flex gap-1 rounded-md border p-1" role="group" aria-label="Vista de tareas">
          <Button size="sm" variant={taskView === "etapas" ? "secondary" : "ghost"} onClick={() => setTaskView("etapas")}>Por etapa</Button>
          <Button size="sm" variant={taskView === "estados" ? "secondary" : "ghost"} onClick={() => setTaskView("estados")}>Por estado</Button>
        </div>
      </CardHeader><CardContent className="space-y-4">
        {tasks.length > 0 && taskView === "etapas" && (
          <ProjectTaskBoard projectId={projectId} steps={taskSteps} tasks={tasks} members={members} focusTaskId={taskId} onUpdated={() => void refetch()} />
        )}
        {tasks.length > 0 && taskView === "estados" && <div className="grid gap-3 lg:grid-cols-3">
          {Object.entries(TASK_STATES).map(([state, label]) => {
            const columnTasks = tasks.filter((task) => task.estado === state);
            return <section key={state} className="min-h-32 rounded-lg border bg-subtle/30 p-2" aria-label={label}>
              <div className="mb-2 flex items-center justify-between px-1"><h3 className="text-sm font-semibold">{label}</h3><Badge variant="secondary">{columnTasks.length}</Badge></div>
              {columnTasks.length ? <ul className="space-y-2">{columnTasks.map((task) => <TaskRow key={task.id} task={task} members={members} steps={taskSteps} onUpdated={() => void refetch()} />)}</ul> : <p className="px-1 py-4 text-xs text-muted-foreground">Sin tareas</p>}
            </section>;
          })}
          </div>}
        {!tasks.length && <p className="text-sm text-muted-foreground">Sin tareas todavía</p>}
      </CardContent></Card>}

      <ProjectControlCards />

      {/* 3. Creador de etapas del proyecto */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm">Etapas del proyecto</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">{completedSteps} de {steps.length} pasos completados</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => onOpenWizard?.(firstPending >= 0 ? firstPending : 0)}>
              <FileText className="mr-1.5 h-4 w-4" />
              {completedSteps === steps.length ? "Revisar expediente" : "Continuar expediente"}
            </Button>
            {!finalized && <Button size="sm" variant="outline" disabled={busy} onClick={() => void changeStatus("completado", "Proyecto finalizado")}>Finalizar</Button>}
            {finalized && <Button size="sm" variant="outline" disabled={busy} onClick={() => void changeStatus("en_proceso", "Proyecto reabierto")}>Reabrir</Button>}
            {!finalized && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void changeStatus("cancelado", "Proyecto cancelado")}>Cancelar</Button>}
          </div>
        </CardHeader>
        <CardContent>
          <ol className="space-y-2">
            {steps.map((step, i) => {
              const active = step.status === "en_proceso";
              const done = step.status === "completado";
              return <li key={step.key}><button type="button" disabled={busy} aria-current={active ? "step" : undefined} onClick={() => onOpenWizard?.(i)} className={`flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent disabled:cursor-default ${done ? "border-success-soft bg-success-tint/50" : active ? "border-info-soft bg-info-tint font-semibold" : ""}`}>
                {done ? <CheckCircle2 className="h-4 w-4 text-success-text" /> : <Circle className={`h-4 w-4 ${active ? "text-info" : "text-muted-foreground"}`} />}
                <span className="flex-1">{i + 1}. {step.label}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${done ? "bg-success-tint text-success-text" : active ? "bg-info-tint text-info" : "bg-subtle text-text-3"}`}>{STEP_LABEL[step.status]}</span>
              </button></li>;
            })}
          </ol>
          {!steps.length && <p className="text-sm text-muted-foreground">Sin pasos todavía</p>}
          <form className="mt-4 flex gap-2" onSubmit={(event) => { event.preventDefault(); void addStep(); }}>
            <LimitedInput wrapperClassName="flex-1" limit={PDF_TEXT_LIMITS.stepLabel} value={newStepLabel} onChange={(event) => setNewStepLabel(event.target.value)} placeholder="Nueva etapa" />
            <Button type="submit" variant="outline" disabled={!newStepLabel.trim() || addingStep}><Plus className="mr-1.5 h-4 w-4" /> Agregar etapa</Button>
          </form>
        </CardContent>
      </Card>

      {/* 4. Creador de tareas */}
      <Card id="nueva-tarea" className="scroll-mt-4"><CardHeader><CardTitle className="text-sm">Agregar tarea</CardTitle></CardHeader><CardContent><TaskForm projectId={projectId} members={members} steps={taskSteps} onSaved={() => void refetch()} /></CardContent></Card>

      {/* 5. Resumen de tareas */}
      <Card><CardHeader><CardTitle className="text-sm">Resumen de tareas</CardTitle></CardHeader><CardContent><div className="grid gap-2 sm:grid-cols-4">
        <div className="rounded-lg border bg-subtle p-3"><p className="text-xs text-muted-foreground">Total</p><p className="text-lg font-bold tabular-nums">{tasks.length}</p></div>
        <div className="rounded-lg border border-success-soft bg-success-tint p-3"><p className="text-xs font-medium text-success-text">Terminadas</p><p className="text-lg font-bold tabular-nums text-success-text">{completedTasks}</p></div>
        <div className="rounded-lg border border-warning-soft bg-warning-tint p-3"><p className="text-xs font-medium text-warning-text">Pendientes</p><p className="text-lg font-bold tabular-nums text-warning-text">{tasks.filter((t) => t.estado === "pendiente").length}</p></div>
        <div className="rounded-lg border border-info-soft bg-info-tint p-3"><p className="text-xs font-medium text-info">No empezadas</p><p className="text-lg font-bold tabular-nums text-info">{tasks.filter((t) => t.estado === "no_empezado").length}</p></div>
      </div></CardContent></Card>

      {/* 7. Historial de etapas */}
      {!!report?.stageHistory.length && <Card><CardHeader><CardTitle className="text-sm">Historial de etapas</CardTitle></CardHeader><CardContent><ol className="space-y-3">
        {report.stageHistory.map((event) => <li key={event.id} className="flex items-start gap-3 rounded-lg border border-info-soft bg-info-tint/50 p-3 text-sm">
          <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-info text-white"><ArrowLeft className="h-3.5 w-3.5 rotate-180" /></span>
          <div className="min-w-0 flex-1"><p className="font-semibold text-info">{event.fromStageName ?? "Inicio"} <span aria-hidden>→</span> {event.toStageName}{event.source === "completado" ? " · Proyecto terminado" : ""}</p><p className="mt-1 text-xs text-text-2">{new Date(event.createdAt).toLocaleString("es-MX")}</p></div>
        </li>)}
      </ol></CardContent></Card>}

      {/* 8. Cotizaciones anidadas */}
      <ProjectQuotesCard projectId={projectId} canLink={tasks.length > 0} />
    </div>
  </div></ProjectControlProvider>;
}
