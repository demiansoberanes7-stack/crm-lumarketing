"use client";

import { useState } from "react";
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd";
import { ArrowDown, ArrowUp, BadgeCheck, Trash2 } from "lucide-react";
import type { StageDto } from "@/lib/types";
import type { PipelineKey } from "@/lib/pipeline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Gestión de etapas: renombrar, reordenar, marcar calificado, agregar, eliminar. */
export function StageManager({
  stages,
  pipeline,
  pipelineLabel,
  onClose,
  onChanged,
}: {
  stages: StageDto[];
  pipeline: PipelineKey;
  pipelineLabel: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [newName, setNewName] = useState("");
  const [deleting, setDeleting] = useState<StageDto | null>(null);
  const [moveTo, setMoveTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function rename(stage: StageDto, name: string) {
    if (!name.trim() || name === stage.name) return;
    await fetch(`/api/pipeline/stages/${stage.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: name.trim() }),
    }).catch(() => null);
    onChanged();
  }

  /** Marca/quita una etapa de avance como "calificado" (alimenta el embudo). */
  async function toggleQualified(stage: StageDto) {
    const kind = stage.kind === "qualified" ? "open" : "qualified";
    await fetch(`/api/pipeline/stages/${stage.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind }),
    }).catch(() => null);
    onChanged();
  }

  async function move(stage: StageDto, dir: -1 | 1) {
    const sorted = [...stages].sort((a, b) => a.position - b.position);
    const idx = sorted.findIndex((s) => s.id === stage.id);
    const swap = sorted[idx + dir];
    if (!swap) return;
    await Promise.all([
      fetch(`/api/pipeline/stages/${stage.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ position: swap.position }),
      }),
      fetch(`/api/pipeline/stages/${swap.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ position: stage.position }),
      }),
    ]).catch(() => null);
    onChanged();
  }

  async function reorder(result: DropResult) {
    const { source, destination } = result;
    if (!destination || source.index === destination.index) return;
    const sorted = [...stages].sort((a, b) => a.position - b.position);
    const ids = sorted.map((s) => s.id);
    const [moved] = ids.splice(source.index, 1);
    if (!moved) return;
    ids.splice(destination.index, 0, moved);
    await fetch("/api/pipeline/stages/reorder", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pipeline, ids }),
    }).catch(() => null);
    onChanged();
  }

  async function add() {
    if (!newName.trim()) return;
    await fetch("/api/pipeline/stages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: newName.trim(), pipeline }),
    }).catch(() => null);
    setNewName("");
    onChanged();
  }

  async function remove(stage: StageDto, moveToId: string | null) {
    setError(null);
    const url = moveToId
      ? `/api/pipeline/stages/${stage.id}?moveTo=${moveToId}`
      : `/api/pipeline/stages/${stage.id}`;
    const res = await fetch(url, { method: "DELETE" }).catch(() => null);
    if (!res) return;
    if (res.status === 409) {
      const data = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;
      if (data?.error?.code === "stage_has_leads") {
        setDeleting(stage);
        return;
      }
      setError(data?.error?.message ?? "No se pudo eliminar");
      return;
    }
    setDeleting(null);
    setMoveTo("");
    onChanged();
  }

  const sorted = [...stages].sort((a, b) => a.position - b.position);
  // Solo las etapas de avance pueden marcarse como "calificado". Cualquier
  // etapa puede eliminarse, con reasignación de tarjetas si las tiene.
  const isAdvance = (s: StageDto) => s.kind === "open" || s.kind === "qualified";

  return (
    <div
      className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4"
      onClick={onClose}
    >
      <div
        className="sheet max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-lg border bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="sheet-head mb-1 font-semibold">Etapas del pipeline de {pipelineLabel}</h3>
        <p className="mb-4 text-xs text-muted-foreground">
          Marca con el check la etapa que significa &quot;lead calificado&quot;: alimenta el embudo y el CPQL.
        </p>
        <DragDropContext onDragEnd={(result) => void reorder(result)}>
          <Droppable droppableId="pipeline-stages">
            {(provided) => (
              <ul
                ref={provided.innerRef}
                {...provided.droppableProps}
                className="space-y-2"
                data-pipeline-stages-list
              >
                {sorted.map((s, i) => (
                  <Draggable key={s.id} draggableId={s.id} index={i}>
                    {(dragProvided) => (
                      <li
                        ref={dragProvided.innerRef}
                        {...dragProvided.draggableProps}
                        {...dragProvided.dragHandleProps}
                        className="flex items-center gap-2"
                      >
                        <Input
                          defaultValue={s.name}
                          onBlur={(e) => void rename(s, e.target.value)}
                          className="flex-1"
                        />
                        {s.kind === "won" && <Badge variant="success">ganado</Badge>}
                        {s.kind === "lost" && <Badge variant="secondary">perdido</Badge>}
                        {s.kind === "qualified" && <Badge variant="default">calificado</Badge>}
                        {isAdvance(s) && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={s.kind === "qualified" ? "Quitar calificado" : "Marcar calificado"}
                            title={s.kind === "qualified" ? "Quitar calificado" : "Marcar calificado"}
                            onClick={() => void toggleQualified(s)}
                          >
                            <BadgeCheck
                              className={cn("h-4 w-4", s.kind === "qualified" ? "text-brand" : "text-muted-foreground/50")}
                            />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Eliminar etapa"
                          onClick={() => void remove(s, null)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={i === 0}
                          aria-label="Subir"
                          onClick={() => void move(s, -1)}
                        >
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={i === sorted.length - 1}
                          aria-label="Bajar"
                          onClick={() => void move(s, 1)}
                        >
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                      </li>
                    )}
                  </Draggable>
                ))}
                {provided.placeholder}
              </ul>
            )}
          </Droppable>
        </DragDropContext>

        {deleting && (
          <div className="mt-4 rounded-md border border-warning-soft bg-warning-tint p-3">
            <p className="text-sm text-warning-text">
              &quot;{deleting.name}&quot; tiene tarjetas. Elige a dónde moverlas:
            </p>
            <div className="mt-2 flex gap-2">
              <select
                value={moveTo}
                onChange={(e) => setMoveTo(e.target.value)}
                className="h-9 flex-1 rounded-md border border-input bg-card px-3 text-sm"
              >
                <option value="">Etapa destino…</option>
                {sorted
                  .filter((s) => s.id !== deleting.id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
              <Button
                variant="destructive"
                size="sm"
                disabled={!moveTo}
                onClick={() => void remove(deleting, moveTo)}
              >
                Mover y eliminar
              </Button>
            </div>
          </div>
        )}

        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}

        <div className="mt-4 flex gap-2 border-t pt-4">
          <Input
            placeholder="Nueva etapa…"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void add();
            }}
          />
          <Button onClick={() => void add()} disabled={!newName.trim()}>
            Agregar
          </Button>
        </div>

        <div className="sheet-foot mt-4 flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </div>
    </div>
  );
}
