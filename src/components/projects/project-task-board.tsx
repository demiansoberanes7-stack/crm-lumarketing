"use client";

import { useEffect, useState } from "react";
import {
  DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { CalendarDays, ChevronDown, GripVertical, Plus, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { TaskRow, type Task, type TaskStep } from "@/components/tasks/task-panel";
import { type CrmMember } from "@/components/member-picker";
import { taskRequest } from "@/components/tasks/api";
import { TASK_STATES } from "@/lib/project-contract";
import { cn } from "@/lib/utils";

const SIN_ETAPA = "__sin_etapa__";
const MOVIL = "movil:";

type Filtro = "todas" | keyof typeof TASK_STATES;

/** Color por estado: gris (sin empezar), ámbar (pendiente), verde (terminada). */
const ESTADO_ESTILO: Record<string, string> = {
  no_empezado: "border-l-muted-foreground bg-card",
  pendiente: "border-l-warning bg-warning-tint",
  terminado: "border-l-success bg-success-tint",
};

const FILTROS: { key: Filtro; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "no_empezado", label: "No empezadas" },
  { key: "pendiente", label: "Pendientes" },
  { key: "terminado", label: "Terminadas" },
];

function fechaCorta(value: string | null): string {
  if (!value) return "Sin fecha";
  return new Date(value).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}

function stageKey(stepKey: string): string {
  return stepKey === SIN_ETAPA ? SIN_ETAPA : stepKey;
}

function CompleteButton({ task, onComplete }: { task: Task; onComplete: (id: string) => void }) {
  if (task.estado === "terminado") {
    return <span className="inline-flex items-center gap-1 rounded-full bg-success-tint px-2 py-1 text-[11px] font-medium text-success-text">Concluida</span>;
  }
  return (
    <button
      type="button"
      onClick={() => onComplete(task.id)}
      aria-label={`Dar por concluida ${task.title}`}
      className="rounded-full border border-success-soft bg-success-tint px-2 py-1 text-[11px] font-semibold text-success-text hover:bg-success-soft"
    >
      Concluir
    </button>
  );
}

function DraggableTask({ task, members, steps, onUpdated, onComplete, focusTaskId, compact = false }: {
  task: Task; members: CrmMember[]; steps: TaskStep[]; onUpdated: () => void; onComplete: (id: string) => void; focusTaskId?: string | null; compact?: boolean;
}) {
  const [detalles, setDetalles] = useState(false);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id });
  const color = ESTADO_ESTILO[task.estado] ?? "border-l-muted-foreground bg-card";
  if (!compact) {
    return (
      <div ref={setNodeRef} className={cn("rounded-md border border-l-4", color, isDragging && "opacity-40")}>
        <div className="flex items-start gap-1">
          <button
            type="button"
            aria-label={`Mover ${task.title}`}
            title="Arrastra para cambiar de etapa"
            className="mt-3 cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-accent active:cursor-grabbing"
            {...listeners}
            {...attributes}
          >
            <GripVertical className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <TaskRow task={task} members={members} steps={steps} onUpdated={onUpdated} initialExpanded={task.id === focusTaskId} />
          </div>
          <div className="p-2"><CompleteButton task={task} onComplete={onComplete} /></div>
        </div>
      </div>
    );
  }

  return (
    <div ref={setNodeRef} className={cn("w-[78vw] max-w-sm shrink-0 snap-start overflow-hidden rounded-2xl border border-l-4 shadow-sm", color, isDragging && "opacity-40")}>
      <div className="flex items-start gap-2 p-3">
        <button
          type="button"
          aria-label={`Mover ${task.title}`}
          title="Arrastra a otra etapa"
          className="mt-0.5 cursor-grab touch-none rounded-lg bg-muted/40 p-2 text-muted-foreground active:cursor-grabbing"
          {...listeners}
          {...attributes}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className={cn("line-clamp-2 text-sm font-semibold", task.estado === "terminado" && "text-muted-foreground line-through")}>{task.title}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Badge variant={task.estado === "terminado" ? "secondary" : "outline"}>{TASK_STATES[task.estado] ?? task.estado}</Badge>
            {task.priority && <Badge variant="outline">{task.priority}</Badge>}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1"><UserRound className="h-3.5 w-3.5" />{task.assigneeName ?? "Sin responsable"}</span>
            <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{fechaCorta(task.dueDate)}</span>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t px-3 py-2">
        <button type="button" className="text-xs font-medium text-brand" onClick={() => setDetalles(!detalles)} aria-expanded={detalles}>
          {detalles ? "Ocultar detalles" : "Ver detalles"}
        </button>
        <div className="flex items-center gap-2">
          <CompleteButton task={task} onComplete={onComplete} />
          <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", detalles && "rotate-180")} />
        </div>
      </div>
      {detalles && <div className="border-t p-3"><ul className="space-y-2"><TaskRow task={task} members={members} steps={steps} onUpdated={onUpdated} initialExpanded={task.id === focusTaskId} /></ul></div>}
    </div>
  );
}

function DesktopColumn({ id, label, count, children }: {
  id: string; label: string; count: number; children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn(
        "min-h-40 rounded-lg border bg-subtle/30 p-2 transition-colors",
        isOver && "border-brand ring-[3px] ring-brand-soft"
      )}
    >
      <div className="mb-2 flex items-center justify-between px-1">
        <h3 className="truncate text-sm font-semibold">{label}</h3>
        <Badge variant="secondary">{count}</Badge>
      </div>
      <ul className="space-y-2">{children}</ul>
    </section>
  );
}

function MobileStageTab({ id, label, count, active, onSelect }: {
  id: string; label: string; count: number; active: boolean; onSelect: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${MOVIL}${id}` });
  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={cn(
        "relative shrink-0 whitespace-nowrap px-3 py-2 text-sm font-medium transition-colors",
        active ? "text-brand" : "text-muted-foreground",
        isOver && "rounded-lg bg-accent-tint ring-2 ring-brand"
      )}
    >
      {label}
      <span className="ml-1 text-xs text-muted-foreground">{count}</span>
      {active && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand" />}
    </button>
  );
}

/** Kanban de tareas por etapa del expediente. En escritorio, columnas; en
 * móvil, pestañas horizontales, chips y carrusel con scroll-snap. */
export function ProjectTaskBoard({ projectId, steps, tasks, members, focusTaskId, onUpdated }: {
  projectId: string; steps: TaskStep[]; tasks: Task[]; members: CrmMember[]; focusTaskId?: string | null; onUpdated: () => void;
}) {
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState("");
  const [activa, setActiva] = useState<string>(steps[0]?.key ?? SIN_ETAPA);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const etapas = [...steps, { key: SIN_ETAPA, label: "Sin etapa" }];
  const enEtapa = (task: Task, key: string) => (task.stepKey ?? null) === (key === SIN_ETAPA ? null : key);
  const visibles = tasks.filter((task) => enEtapa(task, activa) && (filtro === "todas" || task.estado === filtro));

  useEffect(() => {
    const focused = focusTaskId ? tasks.find((task) => task.id === focusTaskId) : null;
    if (focused) setActiva(focused.stepKey ?? SIN_ETAPA);
  }, [focusTaskId, tasks]);

  async function completeTask(taskId: string) {
    setMoving(true); setError("");
    try {
      await taskRequest(`/api/projects/${projectId}/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ estado: "terminado" }),
      });
      onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo concluir la tarea");
    } finally {
      setMoving(false);
    }
  }

  async function onDragEnd(event: DragEndEvent) {
    const taskId = String(event.active.id);
    const over = event.over ? String(event.over.id) : null;
    if (!over) return;
    const destino = over.startsWith(MOVIL) ? over.slice(MOVIL.length) : over;
    const task = tasks.find((item) => item.id === taskId);
    if (!task || (task.stepKey ?? null) === (destino === SIN_ETAPA ? null : destino)) return;
    setMoving(true); setError("");
    try {
      await taskRequest(`/api/projects/${projectId}/tasks/${taskId}/step`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stepKey: destino === SIN_ETAPA ? null : stageKey(destino) }),
      });
      onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo mover la tarea");
    } finally {
      setMoving(false);
    }
  }

  return (
    <DndContext sensors={sensors} onDragEnd={(event) => void onDragEnd(event)}>
    <div className="space-y-3">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {moving && <p role="status" className="text-xs text-muted-foreground">Moviendo tarea…</p>}

      {/* Móvil: pestañas desplazables + carrusel de tarjetas */}
      <div className="lg:hidden -mx-4 space-y-3">
        <div className="no-scrollbar flex overflow-x-auto border-b">
          {etapas.map((step) => (
            <MobileStageTab
              key={step.key}
              id={step.key}
              label={step.label}
              count={tasks.filter((task) => enEtapa(task, step.key)).length}
              active={activa === step.key}
              onSelect={() => setActiva(step.key)}
            />
          ))}
        </div>
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-4">
          {FILTROS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFiltro(item.key)}
              aria-pressed={filtro === item.key}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                filtro === item.key ? "bg-accent text-accent-fg border-accent" : "bg-card text-muted-foreground"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="px-4">
          {visibles.length ? (
            <div className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-3">
              {visibles.map((task) => (
                <DraggableTask key={task.id} task={task} members={members} steps={steps} focusTaskId={focusTaskId} onUpdated={onUpdated} onComplete={(id) => void completeTask(id)} compact />
              ))}
            </div>
          ) : (
            <p className="rounded-2xl border bg-card p-6 text-center text-xs text-muted-foreground">Sin tareas en esta etapa.</p>
          )}
        </div>
        <div className="pointer-events-none sticky bottom-3 z-10 flex justify-center px-4">
          <div className="pointer-events-auto flex w-full max-w-sm items-center justify-between rounded-full bg-surface-bright px-4 py-2 text-card-foreground shadow-lg ring-1 ring-border">
            <span className="text-xs text-muted-foreground">{tasks.length} tareas · {activa === SIN_ETAPA ? "Sin etapa" : etapas.find((e) => e.key === activa)?.label}</span>
            <a href="#nueva-tarea" className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg">
              <Plus className="h-3.5 w-3.5" /> Nueva tarea
            </a>
          </div>
        </div>
      </div>

      {/* Escritorio: columnas arrastrables */}
      <div className="hidden lg:block">
          <div className="grid auto-cols-[minmax(240px,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
            {etapas.map((step) => {
              const columnTasks = tasks.filter((task) => enEtapa(task, step.key));
              return (
                <DesktopColumn key={step.key} id={step.key} label={step.label} count={columnTasks.length}>
                  {columnTasks.map((task) => (
                    <li key={task.id}>
                       <DraggableTask task={task} members={members} steps={steps} focusTaskId={focusTaskId} onUpdated={onUpdated} onComplete={(id) => void completeTask(id)} />
                    </li>
                  ))}
                  {!columnTasks.length && <li className="px-1 py-4 text-xs text-muted-foreground">Sin tareas</li>}
                </DesktopColumn>
              );
            })}
          </div>
      </div>

      <p className="hidden text-xs text-muted-foreground lg:block">Arrastra el asidero de una tarea para moverla a otra etapa. También puedes elegir la etapa al editarla.</p>
    </div>
    </DndContext>
  );
}
