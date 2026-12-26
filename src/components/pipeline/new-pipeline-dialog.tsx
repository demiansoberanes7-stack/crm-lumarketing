"use client";

import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import type { StageKind } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type StageRow = { name: string; kind: StageKind };

/** Las mismas seis etapas sugeridas con las que nace un pipeline en la API. */
const TEMPLATE: readonly StageRow[] = [
  { name: "Nuevo contacto", kind: "open" },
  { name: "Contactado", kind: "open" },
  { name: "Interesado", kind: "qualified" },
  { name: "Negociación", kind: "qualified" },
  { name: "Cierre ganado", kind: "won" },
  { name: "Cierre perdido", kind: "lost" },
];

const KIND_LABELS: Record<StageKind, string> = {
  open: "Abierta",
  qualified: "Calificada",
  won: "Ganada",
  lost: "Perdida",
};

/** Un pipeline propio: cualquier advisor puede crearlo, sin ser admin. */
export function NewPipelineDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (key: string) => void;
}) {
  const [name, setName] = useState("");
  const [stages, setStages] = useState<StageRow[]>(() =>
    TEMPLATE.map((stage) => ({ ...stage }))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function rename(index: number, value: string) {
    setStages((prev) =>
      prev.map((stage, i) => (i === index ? { ...stage, name: value } : stage))
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nombre = name.trim();
    if (!nombre || saving) return;

    const limpios = stages.map((stage) => ({ name: stage.name.trim(), kind: stage.kind }));
    if (limpios.some((stage) => !stage.name)) {
      setError("Ponle nombre a cada etapa.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/pipelines", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: nombre, stages: limpios }),
      });
      const data = (await response.json().catch(() => null)) as {
        pipeline?: { key?: string };
        error?: { message?: string };
      } | null;
      if (!response.ok || !data?.pipeline?.key) {
        setError(data?.error?.message ?? "No se pudo crear el pipeline. Intenta de nuevo.");
        return;
      }
      onCreated(data.pipeline.key);
    } catch {
      setError("No se pudo crear el pipeline. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Agregar pipeline"
      data-new-pipeline-dialog
    >
      <form
        onSubmit={(event) => void submit(event)}
        className="sheet my-auto max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-lg border bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-pop"
      >
        <div className="sheet-head flex items-center justify-between">
          <h3 className="font-semibold">Agregar pipeline</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded p-1 text-text-3 hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Será tuyo: solo tú (y quienes gestionen el equipo) podrás verlo.
        </p>

        <label className="mt-4 block text-sm font-medium" htmlFor="new-pipeline-name">
          Nombre del pipeline
        </label>
        <Input
          id="new-pipeline-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ej. Inmobiliaria residencial"
          maxLength={120}
          required
          className="mt-1"
        />

        <p className="mt-4 kicker">Etapas sugeridas</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Puedes renombrarlas. El tipo de cada etapa (ganada o perdida) se mantiene fijo.
        </p>
        <div className="mt-2 space-y-2" data-new-pipeline-stages>
          {stages.map((stage, index) => (
            <div key={index} className="flex items-center gap-2">
              <span className="w-5 shrink-0 text-right font-mono text-[11px] text-muted-foreground">
                {index + 1}
              </span>
              <Input
                value={stage.name}
                onChange={(event) => rename(index, event.target.value)}
                aria-label={`Nombre de la etapa ${index + 1}`}
                maxLength={60}
                required
                className="flex-1"
              />
              <Badge variant={stage.kind === "won" ? "success" : stage.kind === "lost" ? "secondary" : "outline"}>
                {KIND_LABELS[stage.kind]}
              </Badge>
            </div>
          ))}
        </div>

        {error && (
          <p className="mt-3 text-sm text-danger-text" role="alert">
            {error}
          </p>
        )}

        <div className="sheet-foot mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!name.trim() || saving}>
            {saving ? "Creando…" : "Guardar pipeline"}
          </Button>
        </div>
      </form>
    </div>
  );
}
