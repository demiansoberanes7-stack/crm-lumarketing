"use client";

import { useRemembered } from "@/lib/remembered";
import { Loading } from "@/components/ui/loading";
import { FolderKanban, Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { useCallback, useEffect, useState } from "react";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PdfActions } from "@/components/pdf-actions";
import { LoadError } from "@/components/load-error";
import { ProjectTypePicker } from "./project-type-picker";
import { ProjectWizard } from "./project-wizard";
import { ProjectDetail } from "./project-detail";
import { PhoneList, PhoneRow, Pill } from "@/components/phone-list";
import { useIsPhone } from "@/components/use-is-phone";
import { dayLabel, daysUntil } from "@/lib/inicio-pending";
import { PageHeader } from "@/components/page-header";
import { ModuleSearch } from "@/components/module-search";
import { matchesAllTerms } from "@/lib/search";
import {
  PROJECT_STATUS_BADGE,
  PROJECT_STATUS_LABELS,
  projectTypeBadge,
  projectTypeLabel,
  type ProjectStatus,
} from "@/lib/project-types";
import { confirmAction, showProblem } from "@/components/ui/confirm";

interface Project {
  id: string;
  code: string;
  name: string;
  contactId: string | null;
  supplierId?: string | null;
  service: string | null;
  projectType: string;
  /** Etiqueta congelada del proceso con el que nació el proyecto. */
  projectTypeLabel?: string | null;
  status: ProjectStatus;
  estado?: string | null;
  avance: number;
  prioridad: string | null;
  riesgo?: string | null;
  notas?: string | null;
  assignedUserId?: string | null;
  stageId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  nextMeetingAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  archivedAt: string | null;
}

export function ProjectsClient() {
  const phone = useIsPhone();
  const [projects, setProjects, known] = useRemembered<Project[]>("proyectos", []);
  const [archivedProjects, setArchivedProjects] = useRemembered<Project[]>("proyectos-archivados", []);
  const [showArchived, setShowArchived] = useState(false);
  const [showNewProject, setShowNewProject] = useState(false);
  const [wizardProject, setWizardProject] = useState<string | null>(null);
  const [wizardStep, setWizardStep] = useState(0);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState({ active: false, archived: false });
  const [query, setQuery] = useState("");
  const [clientNames, setClientNames] = useState<Record<string, string>>({});
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});

  const refetch = useCallback(async () => {
    const [activeRes, archivedRes] = await Promise.all([
      fetch("/api/projects?archived=false").catch(() => null),
      fetch("/api/projects?archived=true").catch(() => null),
    ]);
    if (activeRes?.ok) {
      const data = (await activeRes.json()) as { projects: Project[] };
      setProjects(data.projects);
    }
    if (archivedRes?.ok) {
      const data = (await archivedRes.json()) as { projects: Project[] };
      setArchivedProjects(data.projects);
    }
    // Cada pestaña se queja solo de su propia lectura: «Sin proyectos» y «Sin
    // proyectos archivados» siguen siendo estados vacíos reales, no un 500.
    setLoadFailed({ active: !activeRes?.ok, archived: !archivedRes?.ok });
  }, [setArchivedProjects, setProjects]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSelectedProject(params.get("projectId"));
    setSelectedTask(params.get("taskId"));
    void refetch();
  }, [refetch]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch("/api/contacts?limit=200").then((res) => res.ok ? res.json() : null).catch(() => null),
      fetch("/api/members").then((res) => res.ok ? res.json() : null).catch(() => null),
      fetch("/api/suppliers").then((res) => res.ok ? res.json() : null).catch(() => null),
    ]).then(([contactsData, membersData, suppliersData]) => {
      if (!active) return;
      const contacts = (contactsData as { contacts?: { id: string; name: string }[] } | null)?.contacts;
      const suppliers = (suppliersData as { suppliers?: { id: string; name: string }[] } | null)?.suppliers;
      setClientNames(Object.fromEntries([...(contacts ?? []), ...(suppliers ?? [])].map((c) => [c.id, c.name])));
      const members = (membersData as { members?: { userId: string; name: string }[] } | null)?.members;
      if (Array.isArray(members)) {
        setMemberNames(Object.fromEntries(members.map((m) => [m.userId, m.name])));
      }
    });
    return () => { active = false; };
  }, []);

  function openProject(projectId: string, taskId?: string | null) {
    setSelectedProject(projectId);
    setSelectedTask(taskId ?? null);
    const query = new URLSearchParams({ projectId });
    if (taskId) query.set("taskId", taskId);
    window.history.pushState(null, "", `/projects?${query.toString()}`);
  }

  const handleArchive = async (projectId: string, archive: boolean) => {
    await fetch(`/api/projects/${projectId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: archive ? "archive" : "unarchive" }),
    });
    void refetch();
  };

  const handleDelete = async (projectId: string) => {
    if (!(await confirmAction({ title: "¿Eliminar este proyecto archivado?", description: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar proyecto", tone: "danger", slide: true }))) return;
    const response = await fetch(`/api/projects/${projectId}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) await showProblem("No se pudo eliminar el proyecto", "Sigue en Archivados. Revisa tu conexión e intenta de nuevo.");
    void refetch();
  };

  if (selectedProject && !wizardProject) {
    return (
      <ProjectDetail
        projectId={selectedProject}
        taskId={selectedTask}
        onBack={() => { setSelectedProject(null); setSelectedTask(null); window.history.replaceState(null, "", "/projects"); }}
        onUpdated={() => void refetch()}
        onOpenWizard={(step) => {
          setWizardStep(step ?? 0);
          setWizardProject(selectedProject);
        }}
      />
    );
  }

  const displayedProjects = (showArchived ? archivedProjects : projects).filter((p) =>
    matchesAllTerms(query, {
      text: [
        p.code,
        p.name,
        p.service,
        p.projectType,
        projectTypeLabel(p),
        p.status,
        PROJECT_STATUS_LABELS[p.status],
        p.estado,
        p.prioridad,
        p.riesgo,
        p.notas,
        p.contactId,
        clientNames[p.contactId ?? p.supplierId ?? ""] ?? null,
        p.assignedUserId,
        p.assignedUserId ? memberNames[p.assignedUserId] : null,
        p.stageId,
        p.startDate,
        p.endDate,
        p.nextMeetingAt,
        p.createdAt,
        p.updatedAt,
        p.archivedAt ? "archivado" : null,
      ],
    })
  );

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Trabajo · Proyectos"
        title="Proyectos"
        phoneActive={showArchived}
        actions={
          <>
            <AddButton onClick={() => setShowNewProject(true)}>Agregar proyecto</AddButton>
          </>
        }
      >
        <ModuleSearch
          className="mt-3"
          value={query}
          onChange={setQuery}
          placeholder="Buscar proyecto, código, cliente, servicio o estado…"
          resultCount={displayedProjects.length}
        />
      </PageHeader>

      {/* Tabs */}
      <div data-phone-extra className="flex gap-1 border-b px-4 sm:px-6">
        <button
          onClick={() => setShowArchived(false)}
          className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
            !showArchived
              ? "border-foreground text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Proyectos ({projects.length})
        </button>
        <button
          onClick={() => setShowArchived(true)}
          className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
            showArchived
              ? "border-foreground text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Archivados ({archivedProjects.length})
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {loadFailed[showArchived ? "archived" : "active"] &&
        displayedProjects.length === 0 ? (
          <LoadError
            message="No se pudo leer la lista de proyectos."
            detail="No es que no haya proyectos: la lista no llegó. Reintenta y, si sigue, avisa."
            onRetry={() => void refetch()}
          />
        ) : !known ? <Loading label="Cargando proyectos…" /> : displayedProjects.length === 0 ? (
          query.trim() ? (
            <EmptyState icon={FolderKanban} title="Sin resultados" description={`Ningún proyecto coincide con «${query.trim()}».`} action={<Button size="sm" variant="outline" onClick={() => setQuery("")}>Quitar búsqueda</Button>} />
          ) : showArchived ? (
            <EmptyState icon={FolderKanban} title="Sin proyectos archivados" description="Los proyectos archivados aparecerán aquí." />
          ) : (
            <EmptyState icon={FolderKanban} title="Sin proyectos" description="Crea el primero para dar seguimiento a un servicio: tareas, documentos, pagos y fechas en un solo lugar." action={<AddButton onClick={() => setShowNewProject(true)}>Agregar proyecto</AddButton>} />
          )
        ) : phone ? (
          <PhoneList data-project-list="">
            {displayedProjects.map((p) => {
              const client = p.contactId ? clientNames[p.contactId] : null;
              const days = p.endDate && !p.archivedAt && p.status !== "completado" && p.status !== "cancelado" ? daysUntil(p.endDate, new Date()) : null;
              return (
                <PhoneRow
                  key={p.id}
                  icon={FolderKanban}
                  label={`Abrir proyecto ${p.name}`}
                  title={p.name}
                  fields={[
                    { label: "Código", value: p.code },
                    client && { label: "Contacto", value: client },
                    days !== null && { label: days < 0 ? "Debía ser" : "Entrega", value: dayLabel(days), tone: days < 0 ? "text-danger-text" : undefined },
                  ]}
                  pills={<>
                    <Pill tone={p.status === "completado" ? "success" : p.status === "cancelado" ? "danger" : "info"}>{PROJECT_STATUS_LABELS[p.status] ?? p.status}</Pill>
                    {p.prioridad === "alta" && <Pill tone="warning">Alta</Pill>}
                  </>}
                  value={`${p.avance}%`}
                  valueNote="avance"
                  onOpen={() => openProject(p.id)}
                  action={showArchived ? (
                    <Button variant="ghost" size="icon" className="h-11 w-11 text-destructive" aria-label={`Eliminar ${p.name}`} onClick={() => void handleDelete(p.id)}><Trash2 className="h-5 w-5" /></Button>
                  ) : undefined}
                />
              );
            })}
          </PhoneList>
        ) : (
          <div className="space-y-2">
            {displayedProjects.map((p) => (
              <Card
                key={p.id}
                className="cursor-pointer transition-shadow hover:shadow-md"
                role="button"
                aria-label={`Abrir proyecto ${p.name}`}
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openProject(p.id); } }}
                onClick={() => openProject(p.id)}
              >
                <CardHeader className="flex-row items-center justify-between gap-2 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        {p.code}
                      </span>
                      <CardTitle className="text-sm">{p.name}</CardTitle>
                      {projectTypeBadge(p) && <Badge variant="outline">{projectTypeBadge(p)}</Badge>}
                      <Badge variant={PROJECT_STATUS_BADGE[p.status] ?? "secondary"}>
                        {PROJECT_STATUS_LABELS[p.status] ?? p.status}
                      </Badge>
                      {p.prioridad && (
                        <Badge
                          variant={
                            p.prioridad === "alta"
                              ? "destructive"
                              : p.prioridad === "baja"
                                ? "outline"
                                : "secondary"
                          }
                        >
                          {p.prioridad}
                        </Badge>
                      )}
                    </div>
                    {p.service && (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {p.service}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <PdfActions url={`/api/projects/${p.id}/pdf`} filename={`${p.code}.pdf`} compact />
                    {showArchived && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                        onClick={(e) => { e.stopPropagation(); handleDelete(p.id); }}
                        title="Eliminar permanentemente"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={(e) => { e.stopPropagation(); handleArchive(p.id, !showArchived); }}
                      title={showArchived ? "Desarchivar" : "Archivar"}
                    >
                      {showArchived ? (
                        <ArchiveRestore className="h-3.5 w-3.5" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="pt-0 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${p.avance}%` }}
                      />
                    </div>
                    <span className="text-xs font-medium tabular-nums text-muted-foreground">
                      {p.avance}%
                    </span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {showNewProject && (
        <ProjectTypePicker
          onClose={() => setShowNewProject(false)}
          onCreated={(projectId) => {
            setShowNewProject(false);
            openProject(projectId);
            void refetch();
          }}
        />
      )}

      {wizardProject && (
        <ProjectWizard
          projectId={wizardProject}
          initialStep={wizardStep}
          onClose={() => {
            const opened = wizardProject;
            setWizardProject(null);
            setSelectedProject(opened);
            void refetch();
          }}
          onUpdated={() => void refetch()}
        />
      )}
    </div>
  );
}
