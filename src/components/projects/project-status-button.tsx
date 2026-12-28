"use client";

import { useState } from "react";
import { CheckCircle2, ChevronDown, CircleSlash, FilePen, Play } from "lucide-react";
import { taskRequest } from "@/components/tasks/api";
import { Badge } from "@/components/ui/badge";
import { RegisterDialog, type RegisterOption } from "@/components/ui/register-options";
import { PROJECT_STATUS_BADGE, PROJECT_STATUS_LABELS, type ProjectStatus } from "@/lib/project-types";

type Choice = "borrador" | "en_proceso" | "completado" | "cancelado";

const OPTIONS: RegisterOption<Choice>[] = [
  { id: "borrador", icon: FilePen, label: PROJECT_STATUS_LABELS.borrador, description: "Todavía se está preparando." },
  { id: "en_proceso", icon: Play, label: PROJECT_STATUS_LABELS.en_proceso, description: "Ya se está trabajando en él." },
  { id: "completado", icon: CheckCircle2, label: PROJECT_STATUS_LABELS.completado, description: "Todas sus etapas están terminadas." },
  { id: "cancelado", icon: CircleSlash, label: PROJECT_STATUS_LABELS.cancelado, description: "No se hará. No se borra nada y puedes reactivarlo." },
];

/** La etiqueta de estado del proyecto; al tocarla se cambia ahí mismo. */
export function ProjectStatusButton({ projectId, status, pendingSteps, onChanged }: {
  projectId: string; status: ProjectStatus; pendingSteps: number; onChanged: (label: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = PROJECT_STATUS_LABELS[status] ?? status;
  const options = OPTIONS.map((option) => ({
    ...option,
    label: option.label === label ? `${option.label} (actual)` : option.label,
    description: option.id === "completado" && status !== "completado" && pendingSteps > 0
      ? `Antes hay que terminar ${pendingSteps === 1 ? "la etapa que falta" : `las ${pendingSteps} etapas que faltan`}.`
      : option.description,
  }));

  async function pick(next: Choice) {
    if (PROJECT_STATUS_LABELS[next] === label) { setOpen(false); return; }
    setBusy(true); setError("");
    try {
      await taskRequest(`/api/projects/${projectId}/status`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: next }),
      });
      setOpen(false);
      onChanged(PROJECT_STATUS_LABELS[next]);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo cambiar el estado"); }
    finally { setBusy(false); }
  }

  return <>
    <button type="button" data-project-status={status} aria-haspopup="dialog" aria-label={`Estado: ${label}. Cambiar`} onClick={() => { setError(""); setOpen(true); }} className="-my-2 inline-flex min-h-11 items-center rounded-md md:min-h-9">
      <Badge variant={PROJECT_STATUS_BADGE[status] ?? "secondary"} className="gap-1">{label}<ChevronDown className="h-3.5 w-3.5" aria-hidden /></Badge>
    </button>
    {open && <RegisterDialog title="Estado del proyecto" question="¿Cómo va este proyecto?" options={options} disabled={busy} error={error} onPick={(next) => void pick(next)} onClose={() => setOpen(false)} />}
  </>;
}
