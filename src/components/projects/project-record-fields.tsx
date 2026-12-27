"use client";

import { useState } from "react";
import { ContactPicker } from "@/components/contact-picker";
import type { CrmMember } from "@/components/member-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InlineField, patchRecord } from "@/components/ui/inline-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { partyFields, partyId } from "@/lib/party";

type ProjectRecord = {
  id: string; name: string; contactId: string | null; supplierId?: string | null; service: string | null;
  prioridad: string | null; notas?: string | null; riesgo: string | null; assignedUserId: string | null;
};

const LEVELS = {
  prioridad: [{ value: "", label: "Sin prioridad" }, { value: "alta", label: "Alta" }, { value: "media", label: "Media" }, { value: "baja", label: "Baja" }],
  riesgo: [{ value: "", label: "Sin riesgo definido" }, { value: "bajo", label: "Bajo" }, { value: "medio", label: "Medio" }, { value: "alto", label: "Alto" }],
};

/** Datos del proyecto; cada uno se corrige tocándolo. */
export function ProjectRecordFields({ project, partyName, members, onSaved }: {
  project: ProjectRecord; partyName: string | null; members: CrmMember[]; onSaved: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState("");
  const save = async (patch: Record<string, unknown>) => {
    await patchRecord(`/api/projects/${project.id}`, patch);
    onSaved();
  };
  const text = (key: keyof ProjectRecord) => (value: string) => save({ [key]: value || null });
  const responsible = project.assignedUserId ?? "";
  const people = [{ value: "", label: "Sin asignar" }, ...members.map((member) => ({ value: member.userId, label: member.name || member.email }))];
  if (!people.some((person) => person.value === responsible)) people.push({ value: responsible, label: "Miembro no disponible" });

  return (
    <Card data-project-record>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Datos del proyecto</CardTitle></CardHeader>
      <CardContent className="grid grid-cols-2 gap-x-5 gap-y-3">
        <InlineField label="Nombre" className="col-span-2 sm:col-span-1" value={project.name} required limit={PDF_TEXT_LIMITS.projectName} onSave={(name) => save({ name })} />
        <InlineField label="Servicio" value={project.service ?? ""} limit={100} onSave={text("service")} />
        {choosing ? (
          <div className="col-span-2 space-y-2">
            <ContactPicker
              value={partyId(project)}
              onChange={(party) => {
                setError("");
                void save(partyFields(party)).then(() => setChoosing(false), (cause: Error) => setError(cause.message));
              }}
            />
            {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
            <Button size="sm" variant="ghost" onClick={() => { setError(""); setChoosing(false); }}>Cerrar buscador</Button>
          </div>
        ) : (
          <div className="min-w-0">
            <p className="text-xs font-bold text-foreground max-md:text-[13px] max-md:text-text-2">Contacto asociado</p>
            <button
              type="button"
              aria-label={`Contacto asociado: ${partyName ?? "sin capturar"}. Editar`}
              onClick={() => setChoosing(true)}
              className="block w-full rounded-md py-1 text-left text-sm max-md:min-h-11 max-md:no-underline underline decoration-border-strong decoration-dotted underline-offset-4 hover:bg-accent max-md:text-base"
            >
              {partyName ?? "Sin capturar"}
            </button>
          </div>
        )}
        <InlineField label="Responsable" kind="select" value={responsible} options={people} onSave={text("assignedUserId")} />
        <InlineField label="Prioridad" kind="select" value={project.prioridad ?? ""} options={LEVELS.prioridad} onSave={text("prioridad")} />
        <InlineField label="Riesgo" kind="select" value={project.riesgo ?? ""} options={LEVELS.riesgo} onSave={text("riesgo")} />
        <InlineField label="Notas" kind="area" className="col-span-2" value={project.notas ?? ""} limit={PDF_TEXT_LIMITS.projectDescription} onSave={text("notas")} />
      </CardContent>
    </Card>
  );
}
