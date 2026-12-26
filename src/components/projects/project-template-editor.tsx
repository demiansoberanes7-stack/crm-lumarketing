"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  PROJECT_FIELD_TYPES,
  PROJECT_FIELD_TYPE_LABELS,
  PROJECT_TEMPLATE_ICONS,
  PROJECT_TEMPLATE_ICON_LABELS,
  slugifyProjectKey,
  type ProjectTemplateDetail,
  type ProjectTemplateInput,
  type ProjectTemplateStep,
  type ProjectTemplateTask,
} from "@/lib/project-templates";
import type { ProjectFieldDef, ProjectFieldOption } from "@/lib/project-types";

/**
 * Editor de un proceso de proyecto: pasos, campos de cada paso y seguimientos
 * iniciales. Los proyectos ya creados no se tocan — ellos congelaron su
 * definición al nacer.
 */

const FIELD_KEY_FALLBACK = "campo";
const STEP_KEY_FALLBACK = "paso";

type Draft = {
  label: string;
  description: string;
  icon: string;
  steps: ProjectTemplateStep[];
  tasks: ProjectTemplateTask[];
};

function emptyDraft(): Draft {
  return { label: "", description: "", icon: "layers", steps: [newStep(1)], tasks: [] };
}

function toDraft(template: ProjectTemplateDetail): Draft {
  return {
    label: template.label,
    description: template.description ?? "",
    icon: template.icon,
    steps: template.steps.map((step) => ({
      key: step.key,
      label: step.label,
      description: step.description ?? null,
      fields: step.fields.map((field) => ({ ...field })),
    })),
    tasks: template.tasks.map((task) => ({
      title: task.title,
      description: task.description ?? null,
    })),
  };
}

/** Clave única dentro del conjunto, derivada del nombre visible. */
function uniqueKey(base: string, taken: Set<string>, fallback: string): string {
  const root = slugifyProjectKey(base, fallback);
  if (!taken.has(root)) return root;
  for (let i = 2; i <= 99; i++) {
    const candidate = `${root}_${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${root}_${Date.now().toString(36)}`;
}

function newStep(index: number): ProjectTemplateStep {
  return {
    key: `paso_${index}`,
    label: `Paso ${index}`,
    description: null,
    fields: [{ key: `campo_${index}`, label: "Nuevo campo", type: "text" }],
  };
}

function newField(index: number): ProjectFieldDef {
  return { key: `campo_${index}`, label: "Nuevo campo", type: "text" };
}

function OptionsEditor({
  options,
  onChange,
  disabled = false,
}: {
  options: ProjectFieldOption[];
  onChange: (next: ProjectFieldOption[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5 rounded border bg-subtle p-2">
      <p className="text-[11px] font-medium text-text-3">Opciones de la lista</p>
      {options.map((option, i) => (
        <div key={i} className="flex gap-1.5">
          <Input
            aria-label={`Valor de opción ${i + 1}`}
            className="h-8 w-28 text-xs"
            value={option.value}
            disabled={disabled}
            onChange={(e) => {
              const next = options.slice();
              next[i] = { ...option, value: e.target.value.trim() };
              onChange(next);
            }}
          />
          <Input
            aria-label={`Etiqueta de opción ${i + 1}`}
            className="h-8 flex-1 text-xs"
            value={option.label}
            disabled={disabled}
            onChange={(e) => {
              const next = options.slice();
              next[i] = { ...option, label: e.target.value };
              onChange(next);
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 px-2"
            onClick={() => onChange(options.filter((_, j) => j !== i))}
            disabled={disabled}
            aria-label={`Quitar opción ${i + 1}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          onChange([
            ...options,
            { value: uniqueKey(`opcion${options.length + 1}`, new Set(options.map((o) => o.value)), "opcion"), label: "" },
          ])
        }
        disabled={disabled}
      >
        <Plus className="mr-1 h-3.5 w-3.5" /> Agregar opción
      </Button>
    </div>
  );
}

function FieldEditor({
  field,
  onChange,
  onRemove,
  readOnly = false,
}: {
  field: ProjectFieldDef;
  onChange: (next: ProjectFieldDef) => void;
  onRemove: () => void;
  readOnly?: boolean;
}) {
  const needsOptions = field.type === "select" || field.type === "multiselect";
  const isNumber = field.type === "number" || field.type === "currency";
  return (
    <div className="space-y-2 rounded-lg border bg-background p-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          aria-label="Nombre del campo"
          className="h-8 min-w-32 flex-1 text-sm"
          value={field.label}
          disabled={readOnly}
          onChange={(e) => onChange({ ...field, label: e.target.value })}
          placeholder="Nombre del campo"
        />
        <select
          aria-label="Tipo de campo"
          className="h-8 rounded border bg-background px-2 text-xs"
          value={field.type}
          disabled={readOnly}
          onChange={(e) => {
            const type = e.target.value as ProjectFieldDef["type"];
            onChange({
              ...field,
              type,
              options: type === "select" || type === "multiselect" ? field.options ?? [] : undefined,
            });
          }}
        >
          {PROJECT_FIELD_TYPES.map((type) => (
            <option key={type} value={type}>{PROJECT_FIELD_TYPE_LABELS[type]}</option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-[11px] text-text-2">
          <input
            type="checkbox"
            checked={field.required === true}
            disabled={readOnly}
            onChange={(e) => onChange({ ...field, required: e.target.checked ? true : undefined })}
          />
          Obligatorio
        </label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-danger-text"
          onClick={onRemove}
          disabled={readOnly}
          aria-label={`Quitar campo ${field.label}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <details className="rounded border bg-subtle px-2.5 py-1.5">
        <summary className="cursor-pointer text-xs font-medium text-text-2">Configuración avanzada</summary>
        <div className="mt-2 space-y-2">
          <div className="grid gap-1.5 sm:grid-cols-2">
            <Input
              aria-label="Texto de ayuda"
              className="h-8 text-xs"
              value={field.help ?? ""}
              disabled={readOnly}
              onChange={(e) => onChange({ ...field, help: e.target.value || undefined })}
              placeholder="Ayuda para el usuario (opcional)"
            />
            <Input
              aria-label="Valor sugerido"
              className="h-8 text-xs"
              value={field.placeholder ?? ""}
              disabled={readOnly}
              onChange={(e) => onChange({ ...field, placeholder: e.target.value || undefined })}
              placeholder="Ejemplo o valor sugerido (opcional)"
            />
          </div>

          {isNumber && (
            <div className="flex gap-1.5">
              <Input
                aria-label="Mínimo"
                type="number"
                className="h-8 w-28 text-xs"
                value={field.min ?? ""}
                disabled={readOnly}
                onChange={(e) => onChange({ ...field, min: e.target.value === "" ? undefined : Number(e.target.value) })}
                placeholder="Mínimo"
              />
              <Input
                aria-label="Máximo"
                type="number"
                className="h-8 w-28 text-xs"
                value={field.max ?? ""}
                disabled={readOnly}
                onChange={(e) => onChange({ ...field, max: e.target.value === "" ? undefined : Number(e.target.value) })}
                placeholder="Máximo"
              />
            </div>
          )}

          {needsOptions && (
            <OptionsEditor
              options={field.options ?? []}
              disabled={readOnly}
              onChange={(options) => onChange({ ...field, options })}
            />
          )}
        </div>
      </details>
    </div>
  );
}

export function ProjectTemplateEditor({
  template,
  onClose,
  onSaved,
}: {
  template: ProjectTemplateDetail | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => (template ? toDraft(template) : emptyDraft()));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isNew = template === null;
  // Las plantillas iniciales también pueden adaptarse al negocio. Los proyectos
  // existentes conservan su copia congelada, por lo que editar aquí es seguro.
  const readOnly = false;

  function setStep(index: number, next: ProjectTemplateStep) {
    setDraft((d) => ({ ...d, steps: d.steps.map((s, i) => (i === index ? next : s)) }));
  }

  function moveStep(index: number, delta: -1 | 1) {
    setDraft((d) => {
      const target = index + delta;
      if (target < 0 || target >= d.steps.length) return d;
      const steps = d.steps.slice();
      const a = steps[index];
      const b = steps[target];
      if (!a || !b) return d;
      steps[index] = b;
      steps[target] = a;
      return { ...d, steps };
    });
  }

  /** El servidor exige claves válidas y únicas: se derivan del nombre visible. */
  function normalize(draft: Draft): ProjectTemplateInput {
    const usedSteps = new Set<string>();
    const steps: ProjectTemplateStep[] = draft.steps.map((step, i) => {
      const key = usedSteps.has(step.key) || !step.key
        ? uniqueKey(step.label, usedSteps, `${STEP_KEY_FALLBACK}_${i + 1}`)
        : step.key;
      usedSteps.add(key);
      const usedFields = new Set<string>();
      return {
        key,
        label: step.label.trim(),
        description: step.description?.trim() || null,
        fields: step.fields.map((field, j) => {
          const key2 = usedFields.has(field.key) || !field.key
            ? uniqueKey(field.label, usedFields, `${FIELD_KEY_FALLBACK}_${j + 1}`)
            : field.key;
          usedFields.add(key2);
          const options =
            field.type === "select" || field.type === "multiselect"
              ? (field.options ?? []).filter((o) => o.value && o.label)
              : undefined;
          return {
            ...field,
            key: key2,
            label: field.label.trim(),
            placeholder: field.placeholder?.trim() || undefined,
            help: field.help?.trim() || undefined,
            options: options?.length ? options : undefined,
            min: field.min,
            max: field.max,
            required: field.required || undefined,
          };
        }),
      };
    });
    return {
      label: draft.label.trim(),
      description: draft.description.trim() || null,
      icon: draft.icon as ProjectTemplateInput["icon"],
      steps,
      tasks: draft.tasks
        .filter((task) => task.title.trim())
        .map((task) => ({
          title: task.title.trim(),
          description: task.description?.trim() || null,
        })),
    };
  }

  function validate(input: ProjectTemplateInput): string | null {
    if (!input.label) return "Ponle nombre al proceso";
    if (input.steps.length === 0) return "El proceso necesita al menos un paso";
    for (const step of input.steps) {
      if (!step.label) return "Hay un paso sin nombre";
      if (step.fields.length === 0) return `El paso «${step.label}» necesita al menos un campo`;
      for (const field of step.fields) {
        if (!field.label) return `El paso «${step.label}» tiene un campo sin nombre`;
        if (
          (field.type === "select" || field.type === "multiselect") &&
          (!field.options || field.options.length === 0)
        ) {
          return `«${field.label}» es una lista y necesita al menos una opción`;
        }
      }
    }
    return null;
  }

  async function save() {
    const input = normalize(draft);
    const invalid = validate(input);
    if (invalid) {
      setError(invalid);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(
        isNew || !template ? "/api/project-templates" : `/api/project-templates/${template.id}`,
        {
          method: isNew ? "POST" : "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(input),
        }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
          details?: Array<{ message?: string; path?: string[] }>;
        } | null;
        const detail = data?.details?.[0]?.message;
        setError(data?.error?.message ?? detail ?? "No se pudo guardar el proceso");
        return;
      }
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4">
      <div
        role="dialog"
        aria-label={isNew ? "Crear plantilla" : `Editar plantilla ${template?.label ?? "proyecto"}`}
        aria-modal="true"
        className="sheet-frame flex max-h-[92dvh] w-full max-w-3xl flex-col rounded-lg border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b px-5 py-4">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold">
              {isNew ? "Crear plantilla de proyecto" : `Editar plantilla: ${template?.label ?? "proyecto"}`}
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              &quot;Define las etapas de información, tareas iniciales y datos que se pedirán en cada proyecto nuevo.&quot;
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Cerrar editor">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <div className="space-y-1">
              <Label htmlFor="pt-label">Nombre del proceso</Label>
              <Input
                id="pt-label"
                value={draft.label}
                disabled={readOnly}
                onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))}
                placeholder="Instalación de cámaras"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pt-icon">Icono visual</Label>
              <select
                id="pt-icon"
                className="h-9 rounded border bg-background px-2 text-sm"
                value={draft.icon}
                disabled={readOnly}
                onChange={(e) => setDraft((d) => ({ ...d, icon: e.target.value }))}
              >
                {PROJECT_TEMPLATE_ICONS.map((icon) => (
                  <option key={icon} value={icon}>{PROJECT_TEMPLATE_ICON_LABELS[icon]}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="pt-desc">Descripción</Label>
            <Textarea
              id="pt-desc"
              rows={2}
              value={draft.description}
              disabled={readOnly}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
              placeholder="Qué tipo de trabajo usa este proceso"
            />
          </div>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-semibold">Pasos del proceso</h4>
                <p className="mt-0.5 text-xs text-muted-foreground">Cada paso agrupa la información que necesitas recopilar.</p>
              </div>
              {!readOnly && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDraft((d) => ({ ...d, steps: [...d.steps, newStep(d.steps.length + 1)] }))}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Agregar paso
                </Button>
              )}
            </div>

            {draft.steps.map((step, i) => (
              <div key={step.key || i} className="space-y-2 rounded-lg border bg-subtle p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">Paso {i + 1}</span>
                  <Input
                    aria-label={`Nombre del paso ${i + 1}`}
                    className="h-8 min-w-40 flex-1 text-sm"
                    value={step.label}
                    disabled={readOnly}
                    onChange={(e) => setStep(i, { ...step, label: e.target.value })}
                  />
                  {!readOnly && (
                    <>
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Subir paso" title="Subir paso"
                        onClick={() => moveStep(i, -1)} disabled={i === 0}><ChevronUp className="h-4 w-4" /></Button>
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Bajar paso" title="Bajar paso"
                        onClick={() => moveStep(i, 1)} disabled={i === draft.steps.length - 1}><ChevronDown className="h-4 w-4" /></Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-danger-text"
                        aria-label={`Quitar paso ${step.label}`}
                        onClick={() => setDraft((d) => ({ ...d, steps: d.steps.filter((_, j) => j !== i) }))}
                        disabled={draft.steps.length <= 1}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </div>
                <Input
                  aria-label={`Descripción del paso ${i + 1}`}
                  className="h-8 text-xs"
                  value={step.description ?? ""}
                  disabled={readOnly}
                  placeholder="Descripción breve del paso (opcional)"
                  onChange={(e) => setStep(i, { ...step, description: e.target.value || null })}
                />

                <div className="space-y-2 pl-2 sm:pl-8">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-text-3">Información que se capturará</p>
                  {step.fields.map((field, j) => (
                    <FieldEditor
                      key={field.key || j}
                      field={field}
                      readOnly={readOnly}
                      onChange={(next) =>
                        setStep(i, { ...step, fields: step.fields.map((f, k) => (k === j ? next : f)) })
                      }
                      onRemove={() =>
                        setStep(i, { ...step, fields: step.fields.filter((_, k) => k !== j) })
                      }
                    />
                  ))}
                  {!readOnly && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setStep(i, { ...step, fields: [...step.fields, newField(step.fields.length + 1)] })
                      }
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" /> Agregar campo
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">Seguimientos iniciales</h4>
              {!readOnly && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setDraft((d) => ({ ...d, tasks: [...d.tasks, { title: "", description: null }] }))
                  }
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Agregar seguimiento
                </Button>
              )}
            </div>
            <p className="text-[11px] text-text-3">
              Tareas que se crean automáticamente en cada proyecto nuevo de este proceso.
            </p>
            {draft.tasks.map((task, i) => (
              <div key={i} className="space-y-1.5 rounded-lg border bg-subtle p-2.5">
                <div className="flex gap-1.5">
                  <Input
                    aria-label={`Título del seguimiento ${i + 1}`}
                    className="h-8 flex-1 text-sm"
                    value={task.title}
                    disabled={readOnly}
                    placeholder="Llamar al cliente para confirmar medidas"
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        tasks: d.tasks.map((t, j) => (j === i ? { ...t, title: e.target.value } : t)),
                      }))
                    }
                  />
                  {!readOnly && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-danger-text"
                      aria-label={`Quitar seguimiento ${i + 1}`}
                      onClick={() => setDraft((d) => ({ ...d, tasks: d.tasks.filter((_, j) => j !== i) }))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
                <Textarea
                  aria-label={`Descripción del seguimiento ${i + 1}`}
                  rows={2}
                  value={task.description ?? ""}
                  disabled={readOnly}
                  placeholder="Qué debe hacerse o qué resultado esperamos (opcional)"
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      tasks: d.tasks.map((t, j) => (j === i ? { ...t, description: e.target.value || null } : t)),
                    }))
                  }
                />
              </div>
            ))}
          </section>

          {error && (
            <p role="alert" className="rounded border border-danger-soft bg-danger-tint px-3 py-2 text-xs text-danger-text">
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t px-5 py-3">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            {readOnly ? "Cerrar" : "Cancelar"}
          </Button>
          {!readOnly && (
            <Button onClick={() => void save()} disabled={saving}>
              {saving ? "Guardando…" : "Guardar proceso"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
