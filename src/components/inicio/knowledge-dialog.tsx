"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { KNOWLEDGE_MAX_FILES, type KnowledgeDocument } from "@/lib/copilot-knowledge";

const API = "/api/copilot/knowledge";

/** Documentos .md que la IA de consultas lee antes de contestar. */
export function KnowledgeDialog({ onClose }: { onClose: () => void }) {
  const [documents, setDocuments] = useState<KnowledgeDocument[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  const call = useCallback(async (url: string, init?: RequestInit): Promise<boolean> => {
    const response = await fetch(url, init).catch(() => null);
    const data = await response?.json().catch(() => null) as { documents?: KnowledgeDocument[]; error?: { message?: string } } | null;
    if (!response?.ok || !data?.documents) {
      setError(data?.error?.message ?? "No se completó. Revisa tu conexión.");
      return false;
    }
    setDocuments(data.documents);
    return true;
  }, []);
  useEffect(() => { void call(API); }, [call]);

  async function upload(files: File[]) {
    setBusy(true);
    setError("");
    for (const file of files) {
      const form = new FormData();
      form.set("file", file);
      if (!(await call(API, { method: "POST", body: form }))) break;
    }
    setBusy(false);
  }

  async function remove(document: KnowledgeDocument) {
    if (!(await confirmAction({ title: `¿Eliminar «${document.name}»?`, description: "La IA dejará de usarlo en sus respuestas.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    setBusy(true);
    setError("");
    await call(`${API}?id=${encodeURIComponent(document.id)}`, { method: "DELETE" });
    setBusy(false);
  }

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center bg-overlay p-4 sm:items-center" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label="Conocimiento de la IA" className="sheet max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl border bg-card p-5 shadow-xl" onClick={(event) => event.stopPropagation()}>
        <header className="sheet-head mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Conocimiento de la IA</h2>
            <p className="text-sm text-text-2">Sube archivos .md con precios, políticas o procesos. Todo el equipo podrá preguntar por ellos: no incluyas claves ni datos privados.</p>
          </div>
          <Button size="icon" variant="ghost" aria-label="Cerrar" onClick={onClose}><X className="h-4 w-4" /></Button>
        </header>
        {error && <p role="alert" className="mb-3 rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
        {!documents ? (!error && <p className="text-sm text-text-3">Cargando…</p>) : documents.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-text-2">Todavía no hay documentos.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {documents.map((document) => (
              <li key={document.id} className="flex items-center gap-3 px-3 py-2">
                <FileText className="h-4 w-4 shrink-0 text-text-3" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold">{document.name}</span>
                  <span className="block text-xs text-text-2">{Math.max(1, Math.round(document.bytes / 1024))} KB · {new Date(document.updatedAt).toLocaleDateString("es-MX", { dateStyle: "medium" })}</span>
                </span>
                <Button size="icon" variant="ghost" className="text-danger-text" disabled={busy} aria-label={`Eliminar ${document.name}`} onClick={() => void remove(document)}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        )}
        <input ref={picker} type="file" accept=".md,text/markdown" multiple className="sr-only" aria-label="Elegir archivos .md" onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length) void upload(files); }} />
        <Button className="mt-4 min-h-11 w-full" disabled={busy || (documents?.length ?? 0) >= KNOWLEDGE_MAX_FILES} onClick={() => picker.current?.click()}>
          <Upload className="mr-2 h-4 w-4" />{busy ? "Un momento…" : "Cargar .md"}
        </Button>
        <p className="mt-2 text-center text-xs text-text-3">{documents?.length ?? 0} de {KNOWLEDGE_MAX_FILES} · hasta 200 KB cada uno. El mismo nombre reemplaza al anterior.</p>
      </section>
    </div>
  );
}
