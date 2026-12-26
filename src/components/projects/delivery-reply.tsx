"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SURVEY_QUESTIONS } from "@/lib/project-control";
import { cn } from "@/lib/utils";

export function DeliveryReply({ token, status, surveyed }: { token: string; status: string; surveyed: boolean }) {
  const [state, setState] = useState(status);
  const [done, setDone] = useState(surveyed);
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [changes, setChanges] = useState(false);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(body: object): Promise<boolean> {
    setBusy(true); setError("");
    const response = await fetch(`/api/public/deliveries/${encodeURIComponent(token)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
    setBusy(false);
    if (!response?.ok) setError(data?.error?.message ?? "No se envió. Revisa tu conexión e intenta de nuevo.");
    return Boolean(response?.ok);
  }
  async function reply(next: "aceptada" | "correcciones") {
    if (name.trim().length < 2) return setError("Escribe tu nombre.");
    if (next === "correcciones" && !comment.trim()) return setError("Cuéntanos qué hay que cambiar.");
    if (await send({ status: next, name: name.trim(), comment: comment.trim() || undefined })) { setState(next); setComment(""); }
  }
  const alert = error && <p role="alert" className="text-sm font-semibold text-danger-text">{error}</p>;

  if (state === "correcciones") return <p role="status" className="rounded-lg bg-subtle p-4 font-semibold">Recibimos tus cambios. Te enviaremos una nueva entrega.</p>;
  if (state === "aceptada" && done) return <p role="status" className="rounded-lg bg-success-tint p-4 font-semibold text-success-text">Entrega aceptada. ¡Gracias por tu opinión!</p>;
  if (state === "aceptada") return (
    <form className="space-y-5" onSubmit={async (event) => {
      event.preventDefault();
      if (SURVEY_QUESTIONS.some((question) => !scores[question.key])) return setError("Falta calificar alguna pregunta.");
      if (await send({ survey: { ...scores, comment: comment.trim() || undefined } })) setDone(true);
    }}>
      <p role="status" className="rounded-lg bg-success-tint p-3 font-semibold text-success-text">Entrega aceptada. ¿Cómo te fue con nosotros?</p>
      {SURVEY_QUESTIONS.map((question) => (
        <fieldset key={question.key}><legend className="font-semibold">{question.label}</legend>
          <div className="mt-1 flex gap-1">{[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className="grid h-12 w-12 cursor-pointer place-items-center rounded-lg has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
              <input type="radio" name={question.key} value={value} aria-label={`${value} de 5`} className="sr-only" checked={scores[question.key] === value} onChange={() => setScores({ ...scores, [question.key]: value })} />
              <Star className={cn("h-7 w-7", (scores[question.key] ?? 0) >= value ? "fill-warning text-warning" : "text-text-3")} aria-hidden />
            </label>
          ))}</div>
        </fieldset>
      ))}
      <label className="block font-semibold">Comentarios (opcional)<Textarea className="mt-1" rows={3} maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)} /></label>
      {alert}
      <Button type="submit" className="min-h-12 w-full" disabled={busy}>Enviar opinión</Button>
    </form>
  );
  return (
    <div className="space-y-4">
      <label className="block font-semibold">Tu nombre<Input className="mt-1 h-12" autoComplete="name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
      {changes && <label className="block font-semibold">Qué hay que cambiar<Textarea className="mt-1" rows={4} maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)} /></label>}
      {alert}
      {changes ? (
        <div className="flex gap-2"><Button className="min-h-12 flex-1" disabled={busy} onClick={() => void reply("correcciones")}>Enviar cambios</Button><Button variant="outline" className="min-h-12" disabled={busy} onClick={() => { setChanges(false); setError(""); }}>Volver</Button></div>
      ) : (
        <div className="grid gap-2"><Button className="min-h-12" disabled={busy} onClick={() => void reply("aceptada")}>Aceptar la entrega</Button><Button variant="outline" className="min-h-12" disabled={busy} onClick={() => setChanges(true)}>Pedir cambios</Button></div>
      )}
    </div>
  );
}
