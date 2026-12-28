"use client";

import { useCallback, useEffect, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import {
  ArrowRight,
  Briefcase,
  ChartLine,
  Hammer,
  Layers,
  MonitorSmartphone,
  Palette,
  Pencil,
  Plus,
  Rocket,
  Settings,
  Sparkles,
  Target,
  Trash2,
  Users,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LimitedInput, LimitedTextarea } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Label } from "@/components/ui/label";
import { ProjectTemplateEditor } from "./project-template-editor";
import { taskRequest } from "@/components/tasks/api";
import { cn } from "@/lib/utils";
import type { ProjectTemplateDetail, ProjectTemplateSummary } from "@/lib/project-templates";
import { ContactPicker } from "@/components/contact-picker";
import { partyFields } from "@/lib/party";
import { confirmAction } from "@/components/ui/confirm";

/**
 * Selector de plantilla de proyecto: punto de entrada de "Agregar proyecto".
 *
 * La lista viene de `/api/project-templates`, así que cada negocio ve sus
 * propias plantillas. El owner puede crear, editar y borrar desde aquí mismo;
 * los proyectos ya creados no cambian, porque congelan su definición al nacer.
 *
 * El nombre siempre lo captura manualmente quien crea el proyecto. Las
 * cotizaciones se anidan más adelante, desde el detalle del proyecto.
 */

const PROCESS_ICONS: Record<string, typeof Layers> = {
  layers: Layers,
  hammer: Hammer,
  monitor: MonitorSmartphone,
  briefcase: Briefcase,
  rocket: Rocket,
  settings: Settings,
  wrench: Wrench,
  palette: Palette,
  chart: ChartLine,
  users: Users,
  target: Target,
  sparkles: Sparkles,
};

type Editing =
  | { mode: "new" }
  | { mode: "edit"; template: ProjectTemplateDetail }
  | null;

export function ProjectTypePicker({
  onClose,
  onCreated,
  manageOnly = false,
}: {
  onClose: () => void;
  onCreated: (projectId: string) => void;
  /** Solo administrar procesos, sin alta de proyecto. */
  manageOnly?: boolean;
}) {
  const [templates, setTemplates] = useState<ProjectTemplateSummary[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<ProjectTemplateSummary | null>(null);
  const [name, setName] = useState("");
  const [contactId, setContactId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!manageOnly) {
      setLoaded(true);
      return;
    }
    try {
      const res = await fetch("/api/project-templates", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as {
        templates?: ProjectTemplateSummary[];
        canManage?: boolean;
      } | null;
      if (!res.ok || !Array.isArray(data?.templates)) throw new Error("sin procesos");
      setTemplates(data.templates);
      setCanManage(data.canManage === true);
      setSelected((prev) =>
        data.templates?.find((t) => t.key === prev?.key) ??
        data.templates?.find((t) => t.isDefault) ??
        data.templates?.[0] ??
        null
      );
      setLoaded(true);
    } catch {
      setError("No se pudieron cargar los procesos de tu negocio.");
      setLoaded(true);
    }
  }, [manageOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  async function crear() {
    const projectName = name.trim();
    if (!projectName) return;
    setSaving(true);
    setError(null);
    try {
      const res = await taskRequest<{ projectId: string }>("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: projectName,
          ...partyFields(contactId),
          notas: notes.trim() || undefined,
        }),
      });
      onCreated(res.projectId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear el proyecto");
      setSaving(false);
    }
  }

  async function borrar(template: ProjectTemplateSummary) {
    const note =
      template.projectCount > 0
        ? `Tiene ${template.projectCount} proyecto(s); conservan los pasos con los que nacieron.`
        : "";
    if (!(await confirmAction({ title: `¿Borrar el proceso «${template.label}»?`, description: note || undefined, confirmLabel: "Borrar proceso", tone: "danger" }))) {
      return;
    }
    setDeleting(template.id);
    setError(null);
    try {
      const res = await fetch(`/api/project-templates/${template.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(data?.error?.message ?? "No se pudo borrar el proceso");
      } else {
        if (selected?.id === template.id) setSelected(null);
        await load();
      }
    } finally {
      setDeleting(null);
    }
  }

  async function abrirDetalle(template: ProjectTemplateSummary) {
    const res = await fetch(`/api/project-templates/${template.id}`, { cache: "no-store" });
    if (!res.ok) {
      setError("No se pudo abrir el proceso");
      return;
    }
    const data = (await res.json().catch(() => null)) as { template?: ProjectTemplateDetail } | null;
    if (data?.template) setEditing({ mode: "edit", template: data.template });
  }

  return (
    <>
    <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label={manageOnly ? "Plantillas de proyecto" : "Agregar proyecto"}
        aria-modal="true"
        className="sheet max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-lg border bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">
              {manageOnly ? "Plantillas de proyecto" : "Agregar proyecto"}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
               {manageOnly
                 ? "Define una forma de trabajo reutilizable para proyectos futuros."
                 : "Crea un proyecto vacío y define sus etapas y tareas a medida que avances."}
            </p>
          </div>
          {canManage && !editing && (
            <Button size="sm" variant="outline" onClick={() => setEditing({ mode: "new" })}>
              <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Crear plantilla
            </Button>
          )}
        </div>

        {manageOnly && loaded && templates.length === 0 && (
          <p className="mt-4 rounded border bg-subtle p-3 text-xs text-muted-foreground">
            Este negocio no tiene plantillas configuradas. {canManage ? "Crea la primera." : "Pide al propietario que cree la primera."}
          </p>
        )}

        {manageOnly && <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {templates.map((template) => {
            const Icon = PROCESS_ICONS[template.icon] ?? Layers;
            const active = selected?.key === template.key;
            return (
              <div
                key={template.id}
                className={cn(
                  "rounded-lg border transition-colors",
                  active && !manageOnly
                    ? "border-brand bg-primary/10 ring-1 ring-brand"
                    : "border-border"
                )}
              >
                <button
                  type="button"
                  aria-pressed={active}
                  disabled={manageOnly}
                  onClick={() => setSelected(template)}
                  className={cn(
                    "flex w-full flex-col items-start gap-1.5 p-3 text-left",
                    !manageOnly && "hover:bg-accent"
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    <Icon className="h-4 w-4 text-brand" strokeWidth={1.8} />
                    <span className="text-sm font-semibold">{template.label}</span>
                    {template.isDefault && (
                      <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand">recomendada</span>
                    )}
                  </span>
                  <span className="text-xs text-muted-foreground">{template.description}</span>
                  <DataFields className="mt-1.5 w-full" columns={3} items={[
                    { label: "Pasos", value: template.stepsCount + 1 },
                    { label: "Tareas iniciales", value: template.tasksCount },
                    { label: "Proyectos", value: template.projectCount },
                  ]} />
                </button>
                {canManage && (
                  <div className="flex items-center gap-1 border-t px-3 py-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => void abrirDetalle(template)}
                    >
                      <Pencil className="mr-1 h-3.5 w-3.5" />
                      Editar
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs text-danger-text"
                      onClick={() => void borrar(template)}
                      disabled={deleting === template.id}
                    >
                      <Trash2 className="mr-1 h-3.5 w-3.5" />
                      {deleting === template.id ? "Borrando…" : "Borrar"}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>}

        {!manageOnly && (
          <div className="mt-4 space-y-1.5">
            <Label htmlFor="np-name">Nombre del proyecto</Label>
            <LimitedInput
              id="np-name"
              required
              limit={PDF_TEXT_LIMITS.projectName}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Escribe el nombre del proyecto"
            />
            <div className="mt-2">
              <ContactPicker label="Contacto (opcional)" value={contactId} onChange={setContactId} />
            </div>
            <div className="mt-2">
              <Label htmlFor="np-notes">Descripción (opcional)</Label>
              <LimitedTextarea
                id="np-notes"
                limit={PDF_TEXT_LIMITS.projectDescription}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contexto o alcance inicial"
                rows={3}
              />
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 text-xs text-danger-text">
            {error}
          </p>
        )}

        <div className="sheet-foot mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cerrar
          </Button>
          {!manageOnly && (
            <Button disabled={!name.trim() || saving} onClick={() => void crear()}>
              {saving ? "Creando…" : "Crear y continuar"}
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
    {/* Fuera del panel: el vidrio encierra a los `fixed` que tenga dentro. */}
    {editing && (
      <ProjectTemplateEditor
        template={editing.mode === "edit" ? editing.template : null}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          setError(null);
          void load();
        }}
      />
    )}
    </>
  );
}
