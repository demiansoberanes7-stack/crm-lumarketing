"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  LEFTOVER_BATCH,
  LEFTOVER_CONFIRMATION,
  type LeftoverCategory,
  type LeftoverGroup,
  type LeftoversImpact,
  type LeftoversOverview,
} from "@/lib/data-leftovers";
import { cn } from "@/lib/utils";

const API = "/api/admin/data-leftovers";
type Deleted = LeftoversImpact & { backupUrl: string | null; filesUrl: string | null; fileFailures: number };

async function request<T>(init?: RequestInit): Promise<T> {
  const response = await fetch(API, { cache: "no-store", ...init });
  const data = await response.json().catch(() => null) as (T & { error?: { message?: string } }) | null;
  if (!response.ok || !data) throw new Error(data?.error?.message ?? "No se pudo completar la operación.");
  return data;
}
const post = <T,>(body: unknown) =>
  request<T>({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : "Error de conexión.");

type Target = { kind: "rows"; category: LeftoverCategory; ids: string[] } | { kind: "files"; category: LeftoverCategory };

const deletableIds = (group: LeftoverGroup) => group.items?.filter((item) => item.blockedBy.length === 0).map((item) => item.id) ?? [];

/** Todo lo que se puede borrar, en tandas que la API acepta. */
function everyTarget(groups: LeftoverGroup[]): Target[] {
  return groups.flatMap((group): Target[] => {
    if (!group.items) {
      return Array.from({ length: Math.ceil(group.total / LEFTOVER_BATCH) }, () => ({ kind: "files", category: group.key }));
    }
    const ids = deletableIds(group);
    return ids.length > 0 ? [{ kind: "rows", category: group.key, ids }] : [];
  });
}

function sumImpact(parts: LeftoversImpact[]): LeftoversImpact {
  const counts = new Map<string, number>();
  for (const { label, count } of parts.flatMap((part) => part.affected)) counts.set(label, (counts.get(label) ?? 0) + count);
  return {
    total: parts.reduce((sum, part) => sum + part.total, 0),
    affected: [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
  };
}

export function DataLeftoversPanel() {
  const [overview, setOverview] = useState<LeftoversOverview | null>(null);
  const [active, setActive] = useState<LeftoverCategory | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [impact, setImpact] = useState<LeftoversImpact | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  /** Aviso en pantalla: 1, 2 o 3. */
  const [step, setStep] = useState(1);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Deleted[] | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await request<LeftoversOverview>();
      setOverview(next);
      setActive((current) => next.groups.find((group) => group.key === current && group.total > 0)?.key
        ?? next.groups.find((group) => group.total > 0)?.key ?? null);
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const group = overview?.groups.find((item) => item.key === active) ?? null;
  const deletable = group ? deletableIds(group) : [];
  const count = group?.items ? selected.size : Math.min(group?.total ?? 0, LEFTOVER_BATCH);
  const chosen: Target[] = !group ? [] : group.items
    ? [{ kind: "rows", category: group.key, ids: [...selected] }]
    : [{ kind: "files", category: group.key }];
  const everything = everyTarget(overview?.groups ?? []);
  const summary = done && sumImpact(done);
  const fileFailures = done?.reduce((sum, part) => sum + part.fileFailures, 0) ?? 0;

  function resetConfirmation() {
    setImpact(null); setTargets([]); setStep(1); setConfirmation(""); setError(""); setDone(null);
  }
  function select(ids: Set<string>) {
    setSelected(ids); resetConfirmation();
  }

  async function run(work: () => Promise<void>) {
    setBusy(true); setError(""); setDone(null);
    try { await work(); } catch (cause) { setError(messageOf(cause)); } finally { setBusy(false); }
  }
  const review = (next: Target[]) => run(async () => {
    // Las tandas repetidas de archivos verían siempre la primera: se cuentan por su total.
    const rows = next.filter((target) => target.kind === "rows");
    const parts = await Promise.all(rows.map((target) => post<LeftoversImpact>({ action: "preview", target })));
    for (const category of new Set(next.filter((target) => target.kind === "files").map((target) => target.category))) {
      const files = overview!.groups.find((item) => item.key === category)!;
      const batches = next.filter((target) => target.category === category).length;
      const total = Math.min(files.total, batches * LEFTOVER_BATCH);
      parts.push({ total, affected: [{ label: files.label, count: total }] });
    }
    setTargets(next); setStep(1); setConfirmation(""); setImpact(sumImpact(parts));
  });
  const remove = () => run(async () => {
    const results: Deleted[] = [];
    try {
      for (const target of targets) results.push(await post<Deleted>({ action: "delete", target, confirmation }));
    } finally {
      // Si una tanda falla, las anteriores ya se borraron y hay que decirlo.
      setSelected(new Set()); setImpact(null); setTargets([]); setStep(1); setConfirmation("");
      await load();
      if (results.length > 0) setDone(results);
    }
  });

  return (
    <section aria-labelledby="data-leftovers-title" data-leftovers-panel>
      <Card>
        <CardHeader>
          <CardTitle id="data-leftovers-title" className="flex items-center gap-2"><Trash2 className="h-4 w-4" />Datos borrados que siguen guardados</CardTitle>
          <p className="text-sm text-muted-foreground">
            Lo que eliminaste o archivaste{overview ? <> en <strong className="text-foreground">{overview.organizationName}</strong></> : null} y sigue ocupando espacio. Aquí lo borras para siempre; lo vigente no aparece.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
          {done && summary && (
            <div role="status" className="space-y-1 rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">
              <p>Listo: {summary.total.toLocaleString("es-MX")} registro(s) borrados para siempre.{fileFailures > 0 && <> No se pudieron quitar {fileFailures} archivo(s) del servidor.</>}</p>
              {done.some((part) => part.backupUrl) && (
                <p className="flex flex-wrap gap-x-3">Copias, durante 7 días:
                  {done.filter((part) => part.backupUrl).map((part, index) => (
                    <span key={part.backupUrl} className="space-x-2">
                      <a className="underline" href={part.backupUrl!} download>datos {index + 1}</a>
                      {part.filesUrl && <a className="underline" href={part.filesUrl} download>archivos {index + 1}</a>}
                    </span>
                  ))}
                </p>
              )}
            </div>
          )}
          {overview && !overview.backup.ready && (
            <p className="rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
              Puedes revisar la lista, pero todavía no borrar. {overview.backup.message} Se configura en <Link className="underline" href="/settings/performance#admin-backups-title">Respaldos</Link>.
            </p>
          )}
          {!overview ? (!error && <p role="status" className="text-sm text-muted-foreground">Buscando datos borrados…</p>) : !group ? (
            <p className="text-sm text-muted-foreground">No queda nada por limpiar.</p>
          ) : (
            <>
              {everything.length > 0 && !impact && (
                <Button variant="destructive" disabled={busy || !overview.backup.ready} onClick={() => { select(new Set()); void review(everything); }}>
                  {busy ? "Revisando…" : "Limpiar todo"}
                </Button>
              )}
              <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de dato">
                {overview.groups.filter((item) => item.total > 0).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={item.key === active}
                    disabled={busy}
                    onClick={() => { setActive(item.key); select(new Set()); }}
                    className={cn("flex min-h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium", item.key === active ? "border-foreground bg-secondary" : "text-muted-foreground hover:text-foreground")}
                  >
                    {item.label}<span className="tabular-nums">{item.total.toLocaleString("es-MX")}</span>
                  </button>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">{group.description}</p>

              {group.items ? (
                <>
                  <label className="flex items-center gap-3 px-3 text-sm font-medium">
                    <input type="checkbox" className="h-4 w-4" disabled={busy || deletable.length === 0}
                      checked={deletable.length > 0 && selected.size === deletable.length}
                      onChange={(event) => select(new Set(event.target.checked ? deletable : []))} />
                    Elegir todo lo que se puede borrar ({deletable.length})
                  </label>
                  <ul className="max-h-96 divide-y overflow-y-auto rounded-md border">
                    {group.items.map((item) => (
                      <li key={item.id}>
                        <label className={cn("flex items-center gap-3 p-3 text-sm", item.blockedBy.length === 0 && "cursor-pointer hover:bg-accent")}>
                          <input type="checkbox" className="h-4 w-4 shrink-0" disabled={busy || item.blockedBy.length > 0} checked={selected.has(item.id)}
                            onChange={() => { const next = new Set(selected); if (!next.delete(item.id)) next.add(item.id); select(next); }} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{item.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">{[item.detail, new Date(item.removedAt).toLocaleDateString("es-MX", { dateStyle: "medium" })].filter(Boolean).join(" · ")}</span>
                            {item.blockedBy.length > 0 && <span className="block text-xs text-warning-text">Se conserva porque tiene {item.blockedBy.join(", ")}.</span>}
                          </span>
                          {item.blockedBy.length > 0 && <Badge variant="warning" className="shrink-0">En uso</Badge>}
                        </label>
                      </li>
                    ))}
                  </ul>
                  {group.total > group.items.length && <p className="text-xs text-muted-foreground">Se muestran los {group.items.length} más recientes de {group.total.toLocaleString("es-MX")}.</p>}
                </>
              ) : group.total > LEFTOVER_BATCH && (
                <p className="text-xs text-muted-foreground">Se borran por tandas de hasta {LEFTOVER_BATCH}, empezando por los más antiguos.</p>
              )}

              {impact ? (
                <div role="alertdialog" aria-label={`Aviso ${step} de 3`} className="space-y-3 rounded-md border border-danger-soft bg-danger-tint p-4 text-sm">
                  <p className="font-semibold text-danger-text">Aviso {step} de 3</p>
                  {step === 1 && (
                    <>
                      <p>Esto es lo que se borrará{targets.length > 1 ? " de todas las secciones" : ""}:</p>
                      <ul className="flex flex-wrap gap-x-4 gap-y-1">
                        {impact.affected.map((item) => <li key={item.label}>{item.label}: <strong className="tabular-nums">{item.count.toLocaleString("es-MX")}</strong></li>)}
                      </ul>
                    </>
                  )}
                  {step === 2 && (
                    <p>No se puede deshacer desde el CRM. Los clientes se van con su conversación y sus notas. Queda una copia cifrada de los datos por 7 días, pero las fotos no entran en ella y no se recuperan.</p>
                  )}
                  {step === 3 && (
                    <label className="block max-w-xs space-y-1 font-medium">
                      Escribe {LEFTOVER_CONFIRMATION} para confirmar
                      <Input value={confirmation} disabled={busy} autoComplete="off" onChange={(event) => setConfirmation(event.target.value)} />
                    </label>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {step < 3
                      ? <Button variant="destructive" onClick={() => setStep(step + 1)}>Continuar</Button>
                      : <Button variant="destructive" disabled={busy || confirmation !== LEFTOVER_CONFIRMATION} onClick={() => void remove()}>{busy ? "Borrando…" : "Borrar para siempre"}</Button>}
                    <Button variant="outline" disabled={busy} onClick={resetConfirmation}>Cancelar</Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" disabled={busy || count === 0 || !overview.backup.ready} onClick={() => void review(chosen)}>
                  {busy ? "Revisando…" : count > 0 ? `Borrar ${count.toLocaleString("es-MX")}…` : "Elige qué borrar"}
                </Button>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
