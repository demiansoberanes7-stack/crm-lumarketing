"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MemberPicker, type CrmMember } from "@/components/member-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";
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
  const [estado, setEstado] = useState("");
  const [projectId, setProjectId] = useState("");
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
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
  useEffect(() => { const q = new URLSearchParams(window.location.search).get("q"); if (q) setQuery(q); }, []);
  const projects = projectsList.length
    ? projectsList.map((p) => [p.id, p.name] as const)
    : Array.from(new Map(tasks.filter((t) => t.projectId && t.projectName).map((t) => [t.projectId as string, t.projectName as string])).entries());
  const visible = tasks.filter((t) =>
    (showArchived || !t.archivedAt)
    && (!estado || t.estado === estado)
    && (!projectId || (projectId === "__sin_proyecto__" ? !t.projectId : t.projectId === projectId))
    && (!assigneeId || t.assigneeId === assigneeId)
    && (!query.trim() || `${t.title} ${t.description ?? ""} ${t.projectName} ${t.assigneeName ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()))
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
    />
    <div className="grid grid-cols-3 gap-3">{Object.entries(TASK_STATES).map(([state, label]) => <div key={state} className="rounded-lg border p-3"><p className="text-2xl font-bold">{tasks.filter((t) => t.estado === state).length}</p><p className="text-sm">{label}</p></div>)}</div>
    <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-4">
      <label className="text-sm">Buscar tarea<Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Título o proyecto" className="mt-1" /></label>
      <label className="text-sm">Filtrar estado<select className="mt-1 w-full rounded border bg-background p-2" value={estado} onChange={(e) => setEstado(e.target.value)}><option value="">Todos</option>{Object.entries(TASK_STATES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="text-sm">Filtrar proyecto<select className="mt-1 w-full rounded border bg-background p-2" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">Todos</option><option value="__sin_proyecto__">Sin proyecto</option>{projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <MemberPicker label="Filtrar responsable" emptyLabel="Todos" members={members} value={assigneeId} onChange={setAssigneeId} />
      <label className="flex items-end gap-2 pb-2 text-sm">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="h-4 w-4 accent-primary" />
        Mostrar archivadas ({tasks.filter((task) => task.archivedAt).length})
      </label>
    </div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {loading ? <p role="status">Cargando tareas…</p> : visible.length ? <ul className="space-y-3">{visible.map((task) => <TaskRow key={task.id} task={task} members={members} showProject archived={Boolean(task.archivedAt)} onUpdated={() => void load()} />)}</ul> : <p>No hay tareas con estos filtros. Usa «Nueva tarea» para crear una.</p>}
    </div>
  </>;
}
