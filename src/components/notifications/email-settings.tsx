"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Mail, Plus, Send, X } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Priority } from "@/lib/notifications/catalog";
import { MAX_NOTIFICATION_EMAILS, type NotificationEmailOverview } from "@/lib/notifications/email";
import { request } from "./api";
import { Check, Field, selectClass } from "./fields";
import { Loading } from "@/components/ui/loading";

const URL = "/api/settings/notifications/email";
const FROM_PRIORITY: Record<Priority, string> = {
  informativa: "Todos los avisos",
  baja: "De prioridad baja en adelante",
  media: "De prioridad media en adelante (recomendado)",
  alta: "Solo de prioridad alta y crítica",
  critica: "Solo críticos",
};

/** Correos que reciben los avisos, aunque no tengan cuenta en el CRM. */
export function EmailSettings() {
  const [data, setData] = useState<NotificationEmailOverview | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState("");

  const load = useCallback(async () => {
    const result = await request<NotificationEmailOverview>(URL);
    if (!result.ok) { setMessage({ ok: false, text: result.message }); return; }
    setData(result.data);
    setSaved(JSON.stringify(result.data));
    setMessage(null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!data) return message ? <LoadError message={message.text} onRetry={() => void load()} /> : <Loading kind="list" rows={4} label="Cargando…" />;
  const change = (next: Partial<NotificationEmailOverview>) => { setData({ ...data, ...next }); setMessage(null); };

  function add(): string[] {
    const address = draft.trim().toLowerCase();
    if (!address) return data!.recipients;
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(address)) { setMessage({ ok: false, text: `«${address}» no parece un correo.` }); return data!.recipients; }
    const recipients = [...new Set([...data!.recipients, address])];
    change({ recipients });
    setDraft("");
    return recipients;
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    // Lo escrito y no agregado también cuenta: se perdía sin avisar.
    const recipients = add();
    if (draft.trim() && recipients === data!.recipients) return;
    setBusy(true);
    const result = await request<NotificationEmailOverview>(URL, "PUT", { enabled: data!.enabled, accountId: data!.accountId, recipients, minPriority: data!.minPriority });
    setBusy(false);
    if (!result.ok) { setMessage({ ok: false, text: result.message }); return; }
    setData(result.data);
    setSaved(JSON.stringify(result.data));
    setMessage({ ok: true, text: "Guardado." });
  }

  async function test() {
    setBusy(true);
    const result = await request<{ sent: number }>(URL, "POST");
    setBusy(false);
    setMessage(result.ok ? { ok: true, text: `Prueba enviada a ${result.data.sent === 1 ? "1 correo" : `${result.data.sent} correos`}. Si cayó en no deseados, márcalo como «No es spam» y agrega el remitente a tus contactos.` } : { ok: false, text: result.message });
  }

  const changed = JSON.stringify(data) !== saved || Boolean(draft.trim());
  return (
    <form onSubmit={save} className="space-y-5" data-notification-email noValidate>
      <p className="text-sm text-text-2">Además de la campana, los avisos llegan a estos correos. Incluyen nombres de clientes: agrega solo a personas de confianza.</p>
      {data.accounts.length === 0 && (
        <p className="rounded-lg border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
          Falta conectar la cuenta desde la que se envían. <Link href="/settings/email" className="font-semibold underline underline-offset-4">Conectar un correo</Link>
        </p>
      )}
      <Check checked={data.enabled} onChange={(enabled) => change({ enabled, accountId: data.accountId ?? data.accounts.find((account) => account.enabled)?.id ?? null })}><strong>Enviar avisos por correo</strong></Check>

      <div className="space-y-2">
        <Field id="notification-email" label={`Correos que reciben los avisos (${data.recipients.length} de ${MAX_NOTIFICATION_EMAILS})`}>
          <div className="flex gap-2">
            <Input id="notification-email" type="email" inputMode="email" autoComplete="off" className="h-11" placeholder="nombre@correo.com" value={draft} disabled={data.recipients.length >= MAX_NOTIFICATION_EMAILS}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} />
            <Button type="button" variant="outline" className="h-11 shrink-0" disabled={!draft.trim()} onClick={() => add()}><Plus className="h-4 w-4" /> Agregar</Button>
          </div>
        </Field>
        {data.recipients.length > 0 && (
          <ul className="divide-y rounded-lg border bg-card">
            {data.recipients.map((address) => (
              <li key={address} className="flex items-center gap-3 pl-3">
                <Mail className="h-4 w-4 shrink-0 text-text-3" aria-hidden />
                <span className="min-w-0 flex-1 break-all text-sm font-medium">{address}</span>
                <Button type="button" size="icon" variant="ghost" className="h-11 w-11" aria-label={`Quitar ${address}`} onClick={() => change({ recipients: data.recipients.filter((item) => item !== address) })}><X className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="notification-account" label="Se envían desde">
          <select id="notification-account" className={selectClass} value={data.accountId ?? ""} onChange={(event) => change({ accountId: event.target.value || null })}>
            <option value="">Elige una cuenta</option>
            {data.accounts.map((account) => <option key={account.id} value={account.id}>{account.label}{account.enabled ? "" : " · apagada"}</option>)}
          </select>
        </Field>
        <Field id="notification-priority" label="Qué se envía">
          <select id="notification-priority" className={selectClass} value={data.minPriority} onChange={(event) => change({ minPriority: event.target.value as Priority })}>
            {Object.entries(FROM_PRIORITY).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </Field>
      </div>

      {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm font-medium text-success-text" : "text-sm font-medium text-danger-text"}>{message.text}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" disabled={busy || !changed}>{busy ? "Un momento…" : "Guardar correos"}</Button>
        <Button type="button" size="lg" variant="outline" disabled={busy || changed || !data.enabled} onClick={() => void test()}><Send className="h-4 w-4" /> Enviar prueba</Button>
      </div>
    </form>
  );
}
