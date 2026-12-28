"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Note = { id: string; name: string; body: string; createdAt: string };
// Con zona fija, el servidor y el teléfono escriben la misma fecha.
const day = (value: string) => new Date(value).toLocaleDateString("es-MX", { day: "numeric", month: "long", timeZone: "America/Mexico_City" });

/** Notas y dudas del cliente en la liga del avance. */
export function ProgressNotes({ token, initial }: { token: string; initial: Note[] }) {
  const [notes, setNotes] = useState(initial);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setSent(false);
    if (name.trim().length < 2) return setError("Escribe tu nombre.");
    if (!body.trim()) return setError("Escribe tu nota o duda.");
    setBusy(true); setError("");
    const response = await fetch(`/api/public/avance/${encodeURIComponent(token)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: name.trim(), body: body.trim() }) }).catch(() => null);
    const data = await response?.json().catch(() => null) as { note?: Note; error?: { message?: string } } | null;
    setBusy(false);
    if (!response?.ok || !data?.note) return setError(data?.error?.message ?? "No se envió. Revisa tu conexión e intenta de nuevo.");
    setNotes([data.note, ...notes]); setBody(""); setSent(true);
  }

  return (
    <section aria-label="Notas y dudas" className="border-t pt-6">
      <h2 className="text-lg font-bold">Notas y dudas</h2>
      <p className="text-sm text-text-2">Cuéntanos qué te parece o qué quieres preguntar.</p>
      <form className="mt-4 space-y-4" onSubmit={(event) => void send(event)}>
        <label className="block font-semibold">Tu nombre<Input className="mt-1 h-12" autoComplete="name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="block font-semibold">Tu nota o duda<Textarea className="mt-1 text-base" rows={4} maxLength={2000} value={body} onChange={(event) => setBody(event.target.value)} /></label>
        {error && <p role="alert" className="text-sm font-semibold text-danger-text">{error}</p>}
        {sent && <p role="status" className="rounded-lg bg-success-tint p-3 font-semibold text-success-text">Recibimos tu nota. ¡Gracias!</p>}
        <Button type="submit" className="min-h-12 w-full" disabled={busy}>Enviar nota</Button>
      </form>
      {notes.length > 0 && (
        <ul className="mt-6 space-y-3" aria-label="Notas enviadas">
          {notes.map((note) => (
            <li key={note.id} className="rounded-lg bg-subtle p-3">
              <p className="flex justify-between gap-3 text-sm"><span className="min-w-0 break-words font-semibold">{note.name}</span><span className="shrink-0 text-text-2">{day(note.createdAt)}</span></p>
              <p className="mt-1 whitespace-pre-wrap break-words">{note.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
