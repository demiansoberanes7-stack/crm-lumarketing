"use client";

import { useState } from "react";
import { MessagesSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { DurationField } from "@/components/notifications/fields";
import { followUpsSchema, type FollowUp } from "@/lib/follow-ups";

const NAMES = ["Segundo mensaje", "Tercer mensaje"];

/** Lo que el asistente manda solo cuando el cliente deja de contestar. */
export function FollowUpsCard({ value, onSave }: { value: FollowUp[]; onSave: (value: FollowUp[]) => Promise<void> }) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(value);
  const change = (index: number, next: Partial<FollowUp>) => {
    setError("");
    setDraft((list) => list.map((item, i) => i === index ? { ...item, ...next } : index === 0 && next.enabled === false ? { ...item, enabled: false } : item));
  };
  const save = () => {
    const parsed = followUpsSchema.safeParse(draft);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Revisa los mensajes"); return; }
    void onSave(parsed.data);
  };

  return (
    <Card data-follow-ups>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><MessagesSquare className="h-4 w-4" /> Si el cliente no contesta</CardTitle>
        <CardDescription>El asistente manda estos mensajes después de su última respuesta. Si el cliente escribe, ya no salen.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {draft.map((item, index) => (
          <fieldset key={index} disabled={index === 1 && !draft[0]?.enabled} className="space-y-3 rounded-xl border p-3 disabled:opacity-60">
            <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-semibold">
              {NAMES[index]}
              <input type="checkbox" checked={item.enabled} onChange={(event) => change(index, { enabled: event.target.checked })} className="h-5 w-5 accent-primary" />
            </label>
            {item.enabled && (
              <>
                <DurationField id={`follow-up-${index}`} label={index === 0 ? "Se manda si no contesta en" : "Se manda si tampoco contesta en"} minutes={item.delayMinutes} onChange={(delayMinutes) => change(index, { delayMinutes })} />
                <div className="space-y-1.5">
                  <label htmlFor={`follow-up-text-${index}`} className="text-sm font-semibold">Mensaje</label>
                  <Textarea id={`follow-up-text-${index}`} rows={3} maxLength={1000} value={item.text} onChange={(event) => change(index, { text: event.target.value })} />
                  <button type="button" className="min-h-10 rounded-full border px-3 text-sm font-medium" onClick={() => change(index, { text: `${item.text}${item.text ? " " : ""}{nombre}`.slice(0, 1000) })}>+ Nombre del cliente</button>
                </div>
              </>
            )}
          </fieldset>
        ))}
        <p className="text-xs text-text-2">
          Solo salen dentro de las 24 horas del último mensaje del cliente y de 8 de la mañana a 9 de la noche. No salen si una persona atiende el chat, si ya hay una cita o si la oportunidad se cerró.
        </p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {dirty && <Button className="min-h-11" onClick={save}>Guardar mensajes</Button>}
      </CardContent>
    </Card>
  );
}
