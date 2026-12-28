"use client";

import { useState } from "react";
import { ClipboardList, Folder } from "lucide-react";
import { ContactPicker } from "@/components/contact-picker";
import type { CrmMember } from "@/components/member-picker";
import { Button } from "@/components/ui/button";
import { InlineField, patchRecord } from "@/components/ui/inline-field";
import { RecordGrid, RecordItem, RecordSection } from "@/components/ui/record-sheet";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { partyFields, partyId } from "@/lib/party";

type ProjectRecord = {
  id: string; name: string; contactId: string | null; supplierId?: string | null; service: string | null;
  prioridad: string | null; notas?: string | null; riesgo: string | null; assignedUserId: string | null;
};

const LEVELS = {
  prioridad: [{ value: "", label: "Sin definir" }, { value: "alta", label: "Alta" }, { value: "media", label: "Media" }, { value: "baja", label: "Baja" }],
  riesgo: [{ value: "", label: "Sin definir" }, { value: "bajo", label: "Bajo" }, { value: "medio", label: "Medio" }, { value: "alto", label: "Alto" }],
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
    <RecordSection icon={ClipboardList} title="Datos del proyecto" data-project-record>
      <RecordGrid>
        <InlineField label="Nombre" icon={Folder} className="col-span-full" value={project.name} required limit={PDF_TEXT_LIMITS.projectName} onSave={(name) => save({ name })} />
        <InlineField label="Servicio" className="col-span-full" value={project.service ?? ""} limit={100} onSave={text("service")} />
        {choosing ? (
          <div className="col-span-full space-y-2">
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
          <RecordItem label="Contacto asociado" className="col-span-full" onEdit={() => setChoosing(true)} editLabel={`Contacto asociado: ${partyName ?? "sin capturar"}. Editar`}>
            <span className={partyName ? "" : "text-muted-foreground"}>{partyName ?? "Sin capturar"}</span>
          </RecordItem>
        )}
        <InlineField label="Responsable" className="col-span-full" kind="select" value={responsible} options={people} onSave={text("assignedUserId")} />
        <InlineField label="Prioridad" kind="select" value={project.prioridad ?? ""} options={LEVELS.prioridad} onSave={text("prioridad")} />
        <InlineField label="Riesgo" kind="select" value={project.riesgo ?? ""} options={LEVELS.riesgo} onSave={text("riesgo")} />
        <InlineField label="Notas" kind="area" className="col-span-full" value={project.notas ?? ""} limit={PDF_TEXT_LIMITS.projectDescription} onSave={text("notas")} />
      </RecordGrid>
    </RecordSection>
  );
}
