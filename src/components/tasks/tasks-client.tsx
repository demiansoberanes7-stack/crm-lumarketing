"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { type CrmMember } from "@/components/member-picker";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { ModuleSearch } from "@/components/module-search";
import { matchesAllTerms } from "@/lib/search";
import { TASK_STATES } from "@/lib/project-contract";
import { taskRequest } from "./api";
import { TaskRow, type Task } from "./task-panel";
import { NewTaskDialog } from "./new-task-dialog";

type ProjectOption = { id: string; name: string; assignedUserId?: string | null };

export function TasksClient() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projectsList, setProjectsList] = useState<ProjectOption[]>([]);
  const [members, setMembers] = useState<CrmMember[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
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
  }, []);
  useEffect(() => { void load(); const refresh = () => void load(); window.addEventListener("focus", refresh); return () => window.removeEventListener("focus", refresh); }, [load]);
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
      ],
    })
  );
  return <>
    {showNew && (
      <NewTaskDialog
        projects={projectsList.length ? projectsList : projects.map(([id, name]) => ({ id, name }))}
        members={members}
        onClose={() => setShowNew(false)}
        onCreated={() => { setShowNew(false); void load(); }}
      />
    )}
    <div className="h-full space-y-5 overflow-y-auto p-4 sm:p-6">
    <PageHeader
      module="Trabajo · Tareas"
      title="Tareas"
        description="Todas las tareas de tu organización, con o sin proyecto"
      actions={
        <>
          <Link href="/dashboard" className="inline-flex h-9 items-center justify-center rounded-lg border border-border-strong bg-transparent px-3 text-sm font-semibold text-foreground transition-colors hover:border-foreground">Ver en Dashboard</Link>
          <Button variant="outline" onClick={() => void load()}>Actualizar</Button>
          <Button onClick={() => setShowNew(true)}>Nueva tarea</Button>
        </>
      }
      className="rounded-xl border px-4"
    >
      <ModuleSearch
        className="mt-3"
        value={query}
        onChange={setQuery}
        placeholder="Buscar tarea, proyecto, responsable, estado o fecha…"
        resultCount={visible.length}
      />
    </PageHeader>
    <div data-phone-extra className="grid grid-cols-3 gap-3">{Object.entries(TASK_STATES).map(([state, label]) => <div key={state} className="rounded-lg border p-3"><p className="text-2xl font-bold">{tasks.filter((t) => t.estado === state).length}</p><p className="text-sm">{label}</p></div>)}</div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {loading ? <p role="status">Cargando tareas…</p> : visible.length ? <ul className="space-y-3">{visible.map((task) => <TaskRow key={task.id} task={task} members={members} showProject archived={Boolean(task.archivedAt)} onUpdated={() => void load()} />)}</ul> : <p>{query.trim() ? `No hay tareas que coincidan con «${query.trim()}».` : "No hay tareas. Usa «Nueva tarea» para crear una."}</p>}
    </div>
  </>;
}
