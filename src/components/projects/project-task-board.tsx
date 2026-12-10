"use client";

import { useState } from "react";
import {
  DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { TaskRow, type Task, type TaskStep } from "@/components/tasks/task-panel";
import { type CrmMember } from "@/components/member-picker";
import { taskRequest } from "@/components/tasks/api";
import { cn } from "@/lib/utils";

const SIN_ETAPA = "__sin_etapa__";

function DraggableTask({ task, members, steps, onUpdated }: {
  task: Task; members: CrmMember[]; steps: TaskStep[]; onUpdated: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id });
  return (
    <div ref={setNodeRef} className={cn("rounded-md", isDragging && "opacity-40")}>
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
          <TaskRow task={task} members={members} steps={steps} onUpdated={onUpdated} />
        </div>
      </div>
    </div>
  );
}

function StageColumn({ id, label, count, children }: {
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

/** Kanban de tareas por etapa del expediente. Las tareas se arrastran entre
 * columnas y se guardan en `project_task.step_key`. */
export function ProjectTaskBoard({ projectId, steps, tasks, members, onUpdated }: {
  projectId: string; steps: TaskStep[]; tasks: Task[]; members: CrmMember[]; onUpdated: () => void;
}) {
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState("");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const stepList = [...steps, { key: SIN_ETAPA, label: "Sin etapa" }];

  async function onDragEnd(event: DragEndEvent) {
    const taskId = String(event.active.id);
    const over = event.over ? String(event.over.id) : null;
    if (!over) return;
    const task = tasks.find((item) => item.id === taskId);
    const destino = over === SIN_ETAPA ? null : over;
    if (!task || (task.stepKey ?? null) === destino) return;
    setMoving(true); setError("");
    try {
      await taskRequest(`/api/projects/${projectId}/tasks/${taskId}/step`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stepKey: destino }),
      });
      onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo mover la tarea");
    } finally {
      setMoving(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {moving && <p role="status" className="text-xs text-muted-foreground">Moviendo tarea…</p>}
      <DndContext sensors={sensors} onDragEnd={(event) => void onDragEnd(event)}>
        <div className="grid gap-3 lg:auto-cols-[minmax(240px,1fr)] lg:grid-flow-col lg:overflow-x-auto lg:pb-2">
          {stepList.map((step) => {
            const columnTasks = tasks.filter((task) => (task.stepKey ?? null) === (step.key === SIN_ETAPA ? null : step.key));
            return (
              <StageColumn key={step.key} id={step.key} label={step.label} count={columnTasks.length}>
                {columnTasks.map((task) => (
                  <li key={task.id}>
                    <DraggableTask task={task} members={members} steps={steps} onUpdated={onUpdated} />
                  </li>
                ))}
                {!columnTasks.length && <li className="px-1 py-4 text-xs text-muted-foreground">Sin tareas</li>}
              </StageColumn>
            );
          })}
        </div>
      </DndContext>
      <p className="text-xs text-muted-foreground">Arrastra el asidero de una tarea para moverla a otra etapa. También puedes elegir la etapa al editarla.</p>
    </div>
  );
}
