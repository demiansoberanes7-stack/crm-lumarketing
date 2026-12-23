"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  LEFTOVER_BATCH,
  LEFTOVER_CONFIRMATION,
  type LeftoverCategory,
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

export function DataLeftoversPanel() {
  const [overview, setOverview] = useState<LeftoversOverview | null>(null);
  const [active, setActive] = useState<LeftoverCategory | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [impact, setImpact] = useState<LeftoversImpact | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Deleted | null>(null);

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
  const deletable = group?.items?.filter((item) => item.blockedBy.length === 0) ?? [];
  const count = group?.items ? selected.size : Math.min(group?.total ?? 0, LEFTOVER_BATCH);
  const target = group && (group.items
    ? { kind: "rows", category: group.key, ids: [...selected] }
    : { kind: "files", category: group.key });

  function resetConfirmation() {
    setImpact(null); setConfirmation(""); setError(""); setDone(null);
  }
  function select(ids: Set<string>) {
    setSelected(ids); resetConfirmation();
  }

  async function run(work: () => Promise<void>) {
    setBusy(true); setError(""); setDone(null);
    try { await work(); } catch (cause) { setError(messageOf(cause)); } finally { setBusy(false); }
  }
  const review = () => run(async () => setImpact(await post<LeftoversImpact>({ action: "preview", target })));
  const remove = () => run(async () => {
    const result = await post<Deleted>({ action: "delete", target, confirmation });
    setSelected(new Set()); setImpact(null); setConfirmation("");
    await load();
    setDone(result);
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
          {done && (
            <div role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">
              Listo: {done.total.toLocaleString("es-MX")} registro(s) borrados para siempre.
              {done.backupUrl && <> Durante 7 días puedes descargar <a className="underline" href={done.backupUrl} download>la copia de los datos</a>{done.filesUrl && <> y <a className="underline" href={done.filesUrl} download>la de los archivos</a></>}.</>}
              {done.fileFailures > 0 && <> No se pudieron quitar {done.fileFailures} archivo(s) del servidor.</>}
            </div>
          )}
          {overview && !overview.backup.ready && (
            <p className="rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
              Puedes revisar la lista, pero todavía no borrar. {overview.backup.message} Se configura más abajo, en esta misma página.
            </p>
          )}
          {!overview ? (!error && <p role="status" className="text-sm text-muted-foreground">Buscando datos borrados…</p>) : !group ? (
            <p className="text-sm text-muted-foreground">No queda nada por limpiar.</p>
          ) : (
            <>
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
                      onChange={(event) => select(new Set(event.target.checked ? deletable.map((item) => item.id) : []))} />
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
                <div className="space-y-3 rounded-md border border-danger-soft bg-danger-tint p-4 text-sm">
                  <p className="font-medium text-danger-text">Se borrará para siempre:</p>
                  <ul className="flex flex-wrap gap-x-4 gap-y-1">
                    {impact.affected.map((item) => <li key={item.label}>{item.label}: <strong className="tabular-nums">{item.count.toLocaleString("es-MX")}</strong></li>)}
                  </ul>
                  <p className="text-xs text-muted-foreground">
                    {group.key === "propertyPhotos" ? "De las fotos no se guarda copia." : "Se guarda una copia cifrada de los datos por 7 días. Las fotos no entran en esa copia."}
                  </p>
                  <label className="block max-w-xs space-y-1 font-medium">
                    Escribe {LEFTOVER_CONFIRMATION} para confirmar
                    <Input value={confirmation} disabled={busy} autoComplete="off" onChange={(event) => setConfirmation(event.target.value)} />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="destructive" disabled={busy || confirmation !== LEFTOVER_CONFIRMATION} onClick={() => void remove()}>{busy ? "Borrando…" : "Borrar para siempre"}</Button>
                    <Button variant="outline" disabled={busy} onClick={resetConfirmation}>Cancelar</Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" disabled={busy || count === 0 || !overview.backup.ready} onClick={() => void review()}>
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
