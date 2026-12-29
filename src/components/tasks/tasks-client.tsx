"use client";

import { useRemembered } from "@/lib/remembered";
import { Loading } from "@/components/ui/loading";
import { ListTodo } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { useCallback, useEffect, useState } from "react";
import { TASK_GROUPS, taskGroup } from "@/lib/inicio-pending";
import { type CrmMember } from "@/components/member-picker";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { ModuleSearch } from "@/components/module-search";
import { matchesAllTerms } from "@/lib/search";
import { FOLLOW_UP_SAVED } from "@/lib/outcomes";
import { TASK_OUTCOMES, TASK_STATES } from "@/lib/project-contract";
import { taskRequest } from "./api";
import { TaskRow, type Task } from "./task-panel";
import { NewTaskDialog } from "./new-task-dialog";

type ProjectOption = { id: string; name: string; assignedUserId?: string | null };

export function TasksClient() {
  const [tasks, setTasks, known] = useRemembered<Task[]>("tareas", []);
  const [projectsList, setProjectsList] = useState<ProjectOption[]>([]);
  const [members, setMembers] = useState<CrmMember[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!known);
  const load = useCallback(async () => {
    try {
      const [data, team, projectData] = await Promise.all([
        taskRequest<{ tasks: Task[] }>("/api/tareas?archived=true"),
        taskRequest<{ members: CrmMember[] }>("/api/members"),
        taskRequest<{ projects: ProjectOption[] }>("/api/projects"),
      ]);
      setTasks(data.tasks); setMembers(team.members); setProjectsList(projectData.projects); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudieron cargar las tareas"); }
    finally { setLoading(false); }
  }, [setTasks]);
  useEffect(() => { void load(); const refresh = () => { if (document.visibilityState === "visible") void load(); }; window.addEventListener("focus", refresh); window.addEventListener(FOLLOW_UP_SAVED, refresh); document.addEventListener("visibilitychange", refresh); return () => { window.removeEventListener("focus", refresh); window.removeEventListener(FOLLOW_UP_SAVED, refresh); document.removeEventListener("visibilitychange", refresh); }; }, [load]);
  const projects = projectsList.length
    ? projectsList.map((p) => [p.id, p.name] as const)
    : Array.from(new Map(tasks.filter((t) => t.projectId && t.projectName).map((t) => [t.projectId as string, t.projectName as string])).entries());
  const visible = tasks.filter((t) =>
    matchesAllTerms(query, {
      text: [
        t.title,
        t.description,
        t.projectName,
        t.projectId ? null : "Sin proyecto",
        t.estado,
        TASK_STATES[t.estado],
        t.assigneeName,
        t.contactName,
        t.assigneeId,
        t.priority,
        t.dueDate,
        t.startAt,
        t.endAt,
        t.stepKey,
        t.createdAt,
        t.updatedAt,
        t.archivedAt ? "archivada" : null,
        t.outcome ? TASK_OUTCOMES[t.outcome] : null,
      ],
    })
  );
  const today = new Date();
  const groups = TASK_GROUPS.map((group) => ({
    ...group,
    tasks: visible
      .filter((task) => taskGroup(task, today) === group.id)
      // Con fecha primero y la más cercana arriba; lo terminado, lo último al principio.
      .sort((a, b) => group.id === "terminadas" || group.id === "archivadas"
        ? b.updatedAt.localeCompare(a.updatedAt)
        : (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9")),
  })).filter((group) => group.tasks.length > 0);
  return <>
    {showNew && (
      <NewTaskDialog
        projects={projectsList.length ? projectsList : projects.map(([id, name]) => ({ id, name }))}
        members={members}
        onClose={() => setShowNew(false)}
        onCreated={() => { setShowNew(false); void load(); }}
      />
    )}
    <div className="flex h-full min-h-0 flex-col">
    <PageHeader
      module="Trabajo · Tareas"
      title="Tareas"
      description="Todas las tareas de tu organización, con o sin proyecto"
      actions={
        <AddButton full onClick={() => setShowNew(true)}>Agregar tarea</AddButton>
      }
    >
      <ModuleSearch
        className="mt-3"
        value={query}
        onChange={setQuery}
        placeholder="Buscar tarea, proyecto, responsable, estado o fecha…"
        resultCount={visible.length}
      />
    </PageHeader>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
    <div className="grid grid-cols-3 gap-2 sm:gap-3">{Object.entries(TASK_STATES).map(([state, label]) => <div key={state} className="rounded-xl border bg-card p-3"><p className="text-xl font-semibold tabular-nums">{tasks.filter((t) => t.estado === state && !t.outcome).length}</p><p className="text-xs text-text-2">{label}</p></div>)}</div>
    {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    {loading ? <Loading label="Cargando tareas…" /> : visible.length ? groups.map((group) => <section key={group.id} data-task-group={group.id}>
      <h2 className="mb-2 text-sm font-semibold">{group.label} <span className="font-medium text-text-2">{group.tasks.length}</span></h2>
      <ul data-task-list className="space-y-2">{group.tasks.map((task) => <TaskRow key={task.id} task={task} members={members} showProject archived={Boolean(task.archivedAt)} onUpdated={() => void load()} />)}</ul>
    </section>) : query.trim() ? (
      <EmptyState icon={ListTodo} title={`No hay tareas que coincidan con «${query.trim()}».`} action={<Button size="sm" variant="outline" onClick={() => setQuery("")}>Quitar búsqueda</Button>} />
    ) : (
      <EmptyState icon={ListTodo} title="No hay tareas" description="Crea la primera y asígnale responsable y fecha; aparecerá aquí y en el Dashboard." action={<AddButton onClick={() => setShowNew(true)}>Agregar tarea</AddButton>} />
    )}
    </div>
    </div>
  </>;
}
