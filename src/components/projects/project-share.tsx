"use client";

import { useState } from "react";
import { Copy, ExternalLink, Link2, Link2Off, Share2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import type { ControlAction } from "@/lib/project-control";

export type ProjectShareData = { url: string | null; showTasks: boolean; notes: { id: string; name: string; body: string; createdAt: string }[] };

const when = (value: string) => new Date(value).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
const buttonClass = "min-h-11 md:min-h-8";

/** Liga del avance para el cliente y las notas que dejó en ella. Nada se manda solo. */
export function ProjectShare({ share, manager, busy, run }: { share: ProjectShareData; manager: boolean; busy: boolean; run: (action: ControlAction) => Promise<boolean> }) {
  const [copied, setCopied] = useState(false);
  const [showUrl, setShowUrl] = useState(false);
  const { url } = share;

  async function copy(link: string) {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setShowUrl(true); }
  }
  async function send(link: string) {
    if (!navigator.share) return copy(link);
    // Cerrar el menú de compartir también llega como error: no hay nada que avisar.
    await navigator.share({ title: "Avance del proyecto", url: link }).catch(() => undefined);
  }
  async function turnOff() {
    if (await confirmAction({ title: "¿Desactivar la liga?", description: "Quien la tenga ya no podrá abrirla. Si creas otra, será distinta. Las notas se conservan.", confirmLabel: "Desactivar", tone: "danger" }) && await run({ action: "share.set", active: false })) { setCopied(false); setShowUrl(false); }
  }

  return (
    <section aria-label="Avance para el cliente" className="space-y-3" data-project-share>
      <div>
        <h3 className="font-semibold">Avance del proyecto</h3>
        <p className="text-xs text-text-2">El cliente ve el estado y las etapas, y deja sus notas y dudas. No ve dinero, horas ni notas internas.</p>
      </div>
      {!url && <Button size="sm" className={buttonClass} disabled={busy} onClick={() => void run({ action: "share.set", active: true })}><Link2 className="h-4 w-4" /> Crear liga del avance</Button>}
      {url && <>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className={buttonClass} onClick={() => void send(url)}><Share2 className="h-4 w-4" /> Compartir</Button>
          <Button size="sm" variant="outline" className={buttonClass} onClick={() => void copy(url)}><Copy className="h-4 w-4" />{copied ? "Copiada" : "Copiar liga"}</Button>
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-semibold hover:bg-accent md:min-h-8"><ExternalLink className="h-4 w-4" /> Ver como cliente</a>
        </div>
        {showUrl && <Input readOnly aria-label="Liga del avance" className="h-11 text-base md:h-9 md:text-sm" value={url} onFocus={(event) => event.target.select()} />}
        <label className="flex min-h-11 items-center gap-2 md:min-h-8"><input type="checkbox" className="h-5 w-5 shrink-0" checked={share.showTasks} disabled={busy} onChange={(event) => void run({ action: "share.tasks", show: event.target.checked })} /> Mostrar también los nombres de las tareas</label>
        <Button size="sm" variant="ghost" className={buttonClass} disabled={busy} onClick={() => void turnOff()}><Link2Off className="h-4 w-4" /> Desactivar liga</Button>
      </>}
      {share.notes.length > 0 && (
        <div data-client-notes>
          <h4 className="font-semibold">Notas del cliente ({share.notes.length})</h4>
          <ul className="mt-2 space-y-2">
            {share.notes.map((note) => (
              <li key={note.id} className="flex items-start gap-1 rounded-lg bg-subtle p-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap justify-between gap-x-3"><span className="min-w-0 break-words font-semibold">{note.name}</span><span className="text-xs text-text-2">{when(note.createdAt)}</span></p>
                  <p className="mt-1 whitespace-pre-wrap break-words">{note.body}</p>
                </div>
                {manager && <Button size="icon" variant="ghost" className="-my-2 -mr-2 h-11 w-11 shrink-0 md:h-8 md:w-8" disabled={busy} aria-label={`Borrar la nota de ${note.name}`} onClick={async () => { if (await confirmAction({ title: "¿Borrar esta nota del cliente?", description: "También deja de verse en su liga.", confirmLabel: "Borrar", tone: "danger" })) await run({ action: "note.remove", id: note.id }); }}><Trash2 className="h-4 w-4" /></Button>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
