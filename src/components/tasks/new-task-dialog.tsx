"use client";

import { useState, type FormEvent } from "react";
import { MemberPicker, type CrmMember } from "@/components/member-picker";
import { ContactPicker } from "@/components/contact-picker";
import { partyFields } from "@/lib/party";
import { Button } from "@/components/ui/button";
import { ChoiceField } from "@/components/ui/choice-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TASK_STATES } from "@/lib/project-contract";
import { taskRequest } from "./api";

type ProjectOption = { id: string; name: string; assignedUserId?: string | null };

export function NewTaskDialog({
  projects,
  members,
  onClose,
  onCreated,
}: {
  projects: ProjectOption[];
  members: CrmMember[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [projectId, setProjectId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeId, setAssigneeId] = useState<string | null>(projects[0]?.assignedUserId ?? null);
  const [party, setParty] = useState<string | null>(null);
  const [prioridad, setPrioridad] = useState("");
  const [estado, setEstado] = useState("pendiente");
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      await taskRequest(projectId ? `/api/projects/${projectId}/tasks` : "/api/tareas", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          assigneeId: assigneeId || null,
          ...partyFields(party),
          prioridad: prioridad || null,
          estado,
          dueDate: dueDate ? new Date(`${dueDate}T12:00:00`).toISOString() : null,
        }),
      });
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear la tarea");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4" onClick={onClose}>
      <form
        onSubmit={(event) => void submit(event)}
        aria-label="Agregar tarea"
        className="sheet my-auto max-h-[85dvh] w-full max-w-lg space-y-3 overflow-y-auto rounded-xl border bg-card p-5 shadow-pop"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 className="sheet-head font-semibold">Agregar tarea</h3>

        <label className="block text-sm">
          Proyecto
          <select value={projectId} onChange={(e) => {
            const selectedProject = projects.find((project) => project.id === e.target.value);
            setProjectId(e.target.value);
            setAssigneeId(selectedProject?.assignedUserId ?? null);
          }} className="mt-1 w-full rounded-md border bg-background p-2">
            <option value="">Sin proyecto (tarea suelta)</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
        <label className="block text-sm">
          Título
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej. Enviar propuesta al cliente" required />
        </label>
        <label className="block text-sm">
          Descripción
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="Detalle opcional" />
        </label>
        <ContactPicker label="Contacto (opcional)" value={party} onChange={setParty} />
        <div className="grid gap-3 sm:grid-cols-2">
          <MemberPicker label="Responsable" emptyLabel="Sin asignar" members={members} value={assigneeId} onChange={setAssigneeId} />
          <div className="block text-sm">
            Prioridad
            <ChoiceField
              label="Prioridad"
              value={prioridad}
              onChange={(next) => setPrioridad(next)}
              options={[
                { value: "", label: "Sin prioridad" },
                { value: "alta", label: "Alta" },
                { value: "media", label: "Media" },
                { value: "baja", label: "Baja" },
              ]}
              className="mt-1 w-full rounded-md border bg-background p-2"
            />
          </div>
          <div className="block text-sm">
            Estado
            <ChoiceField
              label="Estado"
              value={estado}
              onChange={(next) => setEstado(next)}
              options={Object.entries(TASK_STATES).map(([value, label]) => ({ value, label }))}
              className="mt-1 w-full rounded-md border bg-background p-2"
            />
          </div>
          <label className="block text-sm">
            Fecha límite
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="mt-1" />
          </label>
        </div>
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
        <div className="sheet-foot flex justify-end gap-2 border-t pt-3">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="submit" disabled={!title.trim() || saving}>{saving ? "Guardando…" : "Guardar tarea"}</Button>
        </div>
      </form>
    </div>
  );
}
