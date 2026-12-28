"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadError } from "@/components/load-error";
import { confirmAction } from "@/components/ui/confirm";

type Consent = {
  id: string; name: string; phone: string | null; channel: string;
  consentAt: string | Date | null; consentSource: string | null; consentBy: string | null; adsConsent: boolean;
};
type Event = {
  id: string; contactId: string; consent: string; action: string; source: string | null;
  createdAt: string | Date; actorName: string | null;
};

const KINDS = {
  whatsapp_marketing: { label: "Mensajes de marketing por WhatsApp", grant: "Se registrará que aceptó recibir mensajes de marketing por WhatsApp.", revoke: "Dejará de recibir mensajes de marketing. El historial se conserva." },
  anuncios_meta: { label: "Anuncios en Facebook e Instagram", grant: "Se registrará que aceptó que su teléfono y correo, cifrados, vayan a Meta para mostrarle tus anuncios.", revoke: "Saldrá de tus públicos de Meta. El historial se conserva." },
} as const;
type Kind = keyof typeof KINDS;
const eventLabel = (event: Event) => {
  if (event.consent === "contacto_solicitud") return "Aceptó que lo contacten por su solicitud";
  const text = event.action === "granted" ? "Autorización registrada" : "Autorización revocada";
  return event.consent === "anuncios_meta" ? `${text} para anuncios` : text;
};

export function ConsentsClient() {
  const [kind, setKind] = useState<Kind>("whatsapp_marketing");
  const [contacts, setContacts] = useState<Consent[]>([]);
  const [history, setHistory] = useState<Event[]>([]);
  const [query, setQuery] = useState("");
  const [contactId, setContactId] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const [loadFailure, setLoadFailure] = useState("");

  const refetch = useCallback(async () => {
    const response = await fetch("/api/settings/consents").catch(() => null);
    if (!response?.ok) {
      setFailed(true);
      const data = await response?.clone().json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
      const correlationId = response?.headers.get("x-correlation-id");
      setLoadFailure([
        response ? `HTTP ${response.status}${data?.error?.code ? ` · ${data.error.code}` : ""}` : "Sin respuesta del servidor",
        data?.error?.message,
        correlationId ? `ID de diagnóstico: ${correlationId}` : null,
      ].filter(Boolean).join(" · "));
      return;
    }
    const data = await response.json() as { consents?: Consent[]; history?: Event[] };
    setContacts(data.consents ?? []);
    setHistory(data.history ?? []);
    setFailed(false);
    setLoadFailure("");
  }, []);
  useEffect(() => { void refetch(); }, [refetch]);

  const matches = contacts.filter((contact) =>
    `${contact.name} ${contact.phone ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())
  ).slice(0, 100);

  async function changeConsent(granted: boolean) {
    if (!contactId || busy) return;
    if (granted && !source.trim()) { setError("Indica el medio por el que la persona dio su autorización."); return; }
    if (granted && !(await confirmAction({ title: "¿La persona dio su autorización explícita?", description: KINDS[kind].grant, confirmLabel: "Sí, registrar" }))) return;
    if (!granted && !(await confirmAction({ title: "¿Revocar el consentimiento vigente de este contacto?", description: KINDS[kind].revoke, confirmLabel: "Revocar", tone: "danger" }))) return;
    setBusy(true); setError("");
    const response = await fetch("/api/settings/consents", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ contactId, granted, consent: kind, ...(granted ? { source: source.trim() } : {}) }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
    setBusy(false);
    if (!response?.ok) { setError(data?.error?.message ?? "No se pudo guardar el consentimiento."); return; }
    setContactId(""); setSource(""); await refetch();
  }

  const has = (contact: Consent | undefined) => Boolean(kind === "anuncios_meta" ? contact?.adsConsent : contact?.consentAt);
  const selected = contacts.find((contact) => contact.id === contactId);

  if (failed && contacts.length === 0) return <LoadError message="No se pudo cargar el registro de Consentimientos." detail={loadFailure ? `${loadFailure}. Consulta Ajustes → Diagnóstico para revisar el evento.` : "Consulta Ajustes → Diagnóstico para revisar el error."} onRetry={() => void refetch()} />;

  return <div className="mx-auto max-w-4xl space-y-6">
    <header>
      <h2 className="text-lg font-semibold">Consentimientos</h2>
      <p className="mt-1 text-sm text-muted-foreground">Consulta la autorización vigente y el historial de concesiones y revocaciones. Registra una autorización solo si el contacto la otorgó explícitamente.</p>
    </header>
    <section className="rounded-lg border bg-card p-4">
      <h3 className="font-medium">Registrar o revocar autorización</h3>
      <label className="mt-3 block text-xs font-medium" htmlFor="consent-kind">Para qué</label>
      <select id="consent-kind" className="h-11 w-full rounded-md border bg-background px-3 text-sm sm:h-10" value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
        {(Object.keys(KINDS) as Kind[]).map((id) => <option key={id} value={id}>{KINDS[id].label}</option>)}
      </select>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-xs font-medium" htmlFor="consent-search">Buscar contacto</label>
          <Input id="consent-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nombre o teléfono" />
          <select aria-label="Contacto" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={contactId} onChange={(event) => setContactId(event.target.value)}>
            <option value="">Selecciona un contacto</option>
            {matches.map((contact) => <option key={contact.id} value={contact.id}>{contact.name} · {contact.phone ?? "Sin teléfono"}{has(contact) ? " · Autorizado" : " · Sin autorización"}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium" htmlFor="consent-source">Medio de autorización</label>
          <Input id="consent-source" value={source} onChange={(event) => setSource(event.target.value)} placeholder="Ej. formulario firmado, verbal" />
          <p className="text-xs text-muted-foreground">No actives el consentimiento si no se cuenta con la autorización de la persona.</p>
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={!contactId || busy || has(selected)} onClick={() => void changeConsent(true)}>{busy ? "Guardando…" : "Registrar autorización"}</Button>
        <Button variant="outline" disabled={!contactId || busy || !has(selected)} onClick={() => void changeConsent(false)}>Revocar autorización</Button>
      </div>
    </section>
    <section className="space-y-2">
      <h3 className="font-medium">Historial de consentimientos</h3>
      {history.length === 0 ? <p className="rounded-lg border p-4 text-sm text-muted-foreground">Aún no hay eventos registrados.</p> : <ul className="divide-y rounded-lg border bg-card">
        {history.map((event) => {
          const contact = contacts.find((item) => item.id === event.contactId);
          return <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span><strong>{contact?.name ?? "Contacto"}</strong> · {eventLabel(event)}{event.source ? ` · ${event.source}` : ""}</span>
            <span className="text-xs text-muted-foreground">{new Date(event.createdAt).toLocaleString("es-MX")} · {event.actorName ?? (event.consent !== "whatsapp_marketing" && event.source === "Página del inventario" ? "La propia persona" : "Usuario eliminado")}</span>
          </li>;
        })}
      </ul>}
    </section>
  </div>;
}
