"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, BadgeCheck, LockKeyhole, Trash2 } from "lucide-react";
import type { StageDto } from "@/lib/types";
import { isCanonicalInmobiliarioStage } from "@/lib/pipeline-inmobiliario/stages";
import { ApiError, apiRequest } from "@/lib/crm/property-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type JsonInit = (method: string, body?: unknown) => RequestInit;

const jsonInit: JsonInit = (method, body) => ({
  method,
  headers: { "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

/** Gestión de etapas: renombrar, reordenar, marcar calificado, agregar, eliminar. */
export function StageManager({
  stages,
  pipelineKey,
  canManage,
  onClose,
  onChanged,
}: {
  stages: StageDto[];
  pipelineKey: "general" | "inmobiliario";
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}) {
  const [newName, setNewName] = useState("");
  const [deleting, setDeleting] = useState<StageDto | null>(null);
  const [moveTo, setMoveTo] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function run(action: string, work: () => Promise<void>, success: string) {
    if (busy) return;
    setBusy(action);
    setError(null);
    setFeedback(null);
    try {
      await work();
      setFeedback(success);
      await onChanged();
      return true;
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "No se pudo completar la operación. Revisa tu conexión e inténtalo de nuevo."
      );
      return false;
    } finally {
      setBusy(null);
    }
  }

  function rename(stage: StageDto, name: string) {
    const clean = name.trim();
    if (!clean || clean === stage.name || !canManage) return;
    void run(`rename:${stage.id}`, async () => {
      await apiRequest(`/api/pipeline/stages/${encodeURIComponent(stage.id)}`, jsonInit("PATCH", { name: clean }));
    }, "Nombre guardado.");
  }

  /** Las etapas canónicas y las anclas conservan su tipo. */
  function toggleQualified(stage: StageDto) {
    if (!canManage || !canChangeKind(stage, pipelineKey)) return;
    const kind = stage.kind === "qualified" ? "open" : "qualified";
    void run(`kind:${stage.id}`, async () => {
      await apiRequest(`/api/pipeline/stages/${encodeURIComponent(stage.id)}`, jsonInit("PATCH", { kind }));
    }, "Tipo de etapa actualizado.");
  }

  function move(stage: StageDto, dir: -1 | 1) {
    if (!canManage || busy) return;
    const sorted = [...stages].sort((a, b) => a.position - b.position);
    const idx = sorted.findIndex((s) => s.id === stage.id);
    const swap = sorted[idx + dir];
    if (!swap) return;
    const ordered = [...sorted];
    const current = ordered[idx];
    const destination = ordered[idx + dir];
    if (!current || !destination) return;
    ordered[idx] = destination;
    ordered[idx + dir] = current;
    void run(`move:${stage.id}`, async () => {
      await apiRequest("/api/pipeline/stages/reorder", jsonInit("POST", {
        pipelineKey,
        stageIds: ordered.map((item) => item.id),
      }));
    }, "Orden guardado.");
  }

  function add() {
    const name = newName.trim();
    if (!name || !canManage || busy) return;
    void run("add", async () => {
      await apiRequest("/api/pipeline/stages", jsonInit("POST", { name, pipelineKey }));
      setNewName("");
    }, "Etapa creada en este pipeline.");
  }

  function remove(stage: StageDto, moveToId: string | null) {
    if (!canManage || !canDelete(stage, pipelineKey) || busy) return;
    void run(`delete:${stage.id}`, async () => {
      const query = moveToId ? `?moveTo=${encodeURIComponent(moveToId)}` : "";
      try {
        await apiRequest(`/api/pipeline/stages/${encodeURIComponent(stage.id)}${query}`, jsonInit("DELETE"));
      } catch (cause) {
        if (cause instanceof ApiError && cause.code === "stage_has_leads") {
          setDeleting(stage);
          setMoveTo("");
          throw new StageHasLeadsError();
        }
        throw cause;
      }
      setDeleting(null);
      setMoveTo("");
    }, "Etapa eliminada.");
  }

  const sorted = [...stages].sort((a, b) => a.position - b.position);
  const destinations = sorted.filter(
    (stage) => (stage.pipelineKey ?? pipelineKey) === pipelineKey
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-3 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-pop sm:p-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Etapas del pipeline"
      >
        <div className="mb-4 border-b border-border pb-4">
          <p className="kicker">Configuración comercial</p>
          <h3 className="mt-1 text-lg font-semibold tracking-tight text-foreground">Etapas del pipeline</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-text-2">
            Marca con el check la etapa que significa &quot;lead calificado&quot;: alimenta el embudo y el CPQL.
            Las etapas canónicas y las anclas no se pueden eliminar ni cambiar de tipo.
          </p>
        </div>
        {!canManage && (
          <p className="mb-4 rounded-lg border border-border bg-panel p-3 text-sm text-text-2">
            Sólo un administrador puede modificar las etapas.
          </p>
        )}
        <ul className="space-y-2">
          {sorted.map((stage, i) => {
            const canonical = isCanonicalInmobiliarioStage(
              stage.pipelineKey ?? pipelineKey,
              stage.stageKey ?? ""
            );
            const anchor = stage.kind === "won" || stage.kind === "lost";
            const editable = canManage && !busy;
            const accent = stage.kind === "won" ? "var(--success)" : stage.kind === "lost" ? "var(--danger)" : stage.kind === "qualified" ? "var(--chart-4)" : "var(--accent)";
            return (
              <li key={`${stage.id}:${stage.name}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-subtle p-2">
                <span className="ml-1 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />
                <Input
                  key={`${stage.id}:${stage.name}`}
                  defaultValue={stage.name}
                  readOnly={!canManage}
                  onBlur={(e) => rename(stage, e.target.value)}
                  aria-label={`Nombre de la etapa ${stage.name}`}
                  className="h-9 min-w-[160px] flex-1 bg-card text-xs font-semibold"
                />
                {stage.kind === "won" && <Badge variant="success">ganado</Badge>}
                {stage.kind === "lost" && <Badge variant="secondary">perdido</Badge>}
                {stage.kind === "qualified" && <Badge variant="default">calificado</Badge>}
                {(canonical || anchor) && (
                  <span title="Etapa protegida" aria-label="Etapa protegida">
                    <LockKeyhole className="h-4 w-4 text-text-3" />
                  </span>
                )}
                {(stage.kind === "open" || stage.kind === "qualified") && !canonical && (
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={!editable}
                    aria-label={stage.kind === "qualified" ? "Quitar calificado" : "Marcar calificado"}
                    title={stage.kind === "qualified" ? "Quitar calificado" : "Marcar calificado"}
                    onClick={() => toggleQualified(stage)}
                  >
                    <BadgeCheck
                      className={cn("h-4 w-4", stage.kind === "qualified" ? "text-primary-text" : "text-text-3")}
                    />
                  </Button>
                )}
                {(stage.kind === "open" || stage.kind === "qualified") && !canonical && !anchor && (
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={!editable}
                    aria-label={`Eliminar etapa ${stage.name}`}
                    onClick={() => remove(stage, null)}
                  >
                    <Trash2 className="h-4 w-4 text-danger-text" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={!editable || i === 0}
                  aria-label={`Subir ${stage.name}`}
                  onClick={() => move(stage, -1)}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={!editable || i === sorted.length - 1}
                  aria-label={`Bajar ${stage.name}`}
                  onClick={() => move(stage, 1)}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ul>

        {deleting && (
          <div className="mt-4 rounded-xl border border-warning-soft bg-warning-tint p-3">
            <p className="text-sm font-medium text-warning-text">
              &quot;{deleting.name}&quot; tiene tarjetas. Elige a dónde moverlas:
            </p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <select
                value={moveTo}
                onChange={(e) => setMoveTo(e.target.value)}
                className="ui-control min-w-0 flex-1"
                aria-label="Etapa destino"
              >
                <option value="">Etapa destino…</option>
                {destinations
                  .filter((stage) => stage.id !== deleting.id)
                  .map((stage) => (
                    <option key={stage.id} value={stage.id}>
                      {stage.name}
                    </option>
                  ))}
              </select>
              <Button
                variant="destructive"
                size="sm"
                disabled={!moveTo || Boolean(busy)}
                onClick={() => remove(deleting, moveTo)}
              >
                Mover y eliminar
              </Button>
            </div>
          </div>
        )}

        {error && error !== STAGE_HAS_LEADS_MESSAGE && (
          <p role="alert" className="mt-3 rounded-lg border border-danger-soft bg-danger-tint px-3 py-2 text-sm text-danger-text">{error}</p>
        )}
        {feedback && <p role="status" className="mt-3 rounded-lg border border-success-soft bg-success-tint px-3 py-2 text-sm text-success-text">{feedback}</p>}
        {busy && <p role="status" className="mt-2 text-xs text-text-3">Guardando…</p>}

        {canManage && (
          <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 sm:flex-row">
            <Input
              placeholder="Nueva etapa…"
              value={newName}
              disabled={Boolean(busy)}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") add();
              }}
              className="min-w-0 flex-1"
            />
            <Button onClick={add} disabled={!newName.trim() || Boolean(busy)}>
              Agregar
            </Button>
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </div>
    </div>
  );
}

function canChangeKind(stage: StageDto, pipelineKey: string) {
  return !isCanonicalInmobiliarioStage(stage.pipelineKey ?? pipelineKey, stage.stageKey ?? "")
    && stage.kind !== "won"
    && stage.kind !== "lost";
}

function canDelete(stage: StageDto, pipelineKey: string) {
  return canChangeKind(stage, pipelineKey);
}

const STAGE_HAS_LEADS_MESSAGE = "Selecciona una etapa destino para mover las tarjetas.";
class StageHasLeadsError extends Error {
  constructor() {
    super(STAGE_HAS_LEADS_MESSAGE);
  }
}
