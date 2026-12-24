"use client";

import { useState } from "react";
import { AlertTriangle, Check, Copy, Loader2, RotateCcw } from "lucide-react";
import type { MessageMediaDto } from "@/lib/types";

const NOTICE: Partial<Record<MessageMediaDto["transcription"], string>> = {
  uncertain: "Puede tener errores. Escucha el audio para confirmar.",
  no_speech: "No se detectaron palabras en este audio.",
  failed: "No se pudo transcribir.",
};

const ACTION =
  "inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium text-text-2 hover:bg-subtle disabled:opacity-60";

/** Estado y texto de una nota de voz, con copiar y reintentar. */
export function VoiceTranscript({ media }: { media: MessageMediaDto }) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (media.transcription === "processing") {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 text-[12px] text-text-3">
        <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" strokeWidth={1.7} />
        Transcribiendo…
      </span>
    );
  }

  const notice = NOTICE[media.transcription];
  if (!media.transcript && !notice) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(media.transcript ?? "");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("No se pudo copiar.");
    }
  }

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/media/${media.assetId}/transcription`, { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? "No se pudo reintentar.");
      }
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="flex flex-col gap-1">
      {media.transcript && (
        <span className="block whitespace-pre-wrap break-words border-l-2 border-brand/40 pl-2 text-[12.5px] text-text-2">
          {media.transcript}
        </span>
      )}
      {notice && (
        <span className="flex items-start gap-1 text-[11.5px] text-text-3">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
          {notice}
        </span>
      )}
      <span className="-ml-1.5 flex flex-wrap gap-1">
        {media.transcript && (
          <button type="button" className={ACTION} onClick={() => void copy()}>
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copiado" : "Copiar texto"}
          </button>
        )}
        {notice && (
          <button type="button" className={ACTION} disabled={busy} onClick={() => void retry()}>
            <RotateCcw className="h-3.5 w-3.5" /> Reintentar
          </button>
        )}
      </span>
      {error && <span role="alert" className="text-[11.5px] text-danger-text">{error}</span>}
    </span>
  );
}
