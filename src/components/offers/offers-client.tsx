"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Download, Handshake, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChoiceField } from "@/components/ui/choice-field";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LimitedTextarea } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { LoadError } from "@/components/load-error";
import { ModuleSearch } from "@/components/module-search";
import { PageHeader } from "@/components/page-header";
import { matchesAllTerms } from "@/lib/search";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import { INSIGHT_TONES, type InsightTone } from "@/lib/chart-colors";
import { teamRoleLabel } from "@/lib/auth/team-roles";
import type { ContactTypeLabels } from "@/lib/contact-type-labels";
import { useContactTypeLabels } from "@/components/contacts/use-contact-type-labels";

type ContactOption = { id: string; name: string; phone: string | null; estado?: "cliente" | "prospecto"; assignedUserId?: string | null };
type PropertyOption = { id: string; name: string; tipo: "producto" | "inmueble"; price: number; currency: string; caracteristicas: Record<string, string> | null };
type MemberOption = { userId: string; name: string; role?: string };
type OfferEvent = { id: string; kind: string; amountCents: number | null; message: string | null; actorUserId: string | null; createdAt: string };
type Offer = {
  id: string;
  code: string;
  contactId: string;
  contactName: string;
  contactType: "cliente" | "prospecto";
  propertyId: string;
  propertyName: string;
  propertyCode: string | null;
  advisorUserId: string | null;
  advisorName: string | null;
  status: string;
  currency: string;
  askingPriceCents: number;
  currentAmountCents: number;
  notes: string | null;
  updatedAt: string;
  events?: OfferEvent[];
  propertyDescription?: string | null;
  contactPhone?: string | null;
};

function codeOf(property: PropertyOption): string | null {
  return Object.entries(property.caracteristicas ?? {}).find(([key]) => ["código", "codigo", "code"].includes(key.trim().toLowerCase()))?.[1] ?? null;
}

function statusTone(status: string): InsightTone {
  if (status === "aceptada" || status === "cerrada") return "positive";
  if (status === "rechazada") return "critical";
  return "attention";
}

function eventLabel(kind: string): string {
  return ({
    oferta_inicial: "Oferta inicial",
    contraoferta: "Contraoferta",
    aceptada: "Oferta aceptada",
    rechazada: "Oferta rechazada",
    nota: "Nota de seguimiento",
  } as Record<string, string>)[kind] ?? kind;
}

export function OffersClient() {
  const contactTypeLabels = useContactTypeLabels();
  const contactTypeLabel = (type: "cliente" | "prospecto") => type === "cliente" ? contactTypeLabels.cliente : contactTypeLabels.prospecto;
  const [offers, setOffers] = useState<Offer[]>([]);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [properties, setProperties] = useState<PropertyOption[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [failed, setFailed] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [detail, setDetail] = useState<Offer | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    const [offersRes, contactsRes, propertiesRes, membersRes] = await Promise.all([
      fetch("/api/ofertas").catch(() => null),
      fetch("/api/contacts?archived=false").catch(() => null),
      fetch("/api/catalog?limit=500").catch(() => null),
      fetch("/api/members").catch(() => null),
    ]);
    if (!offersRes?.ok || !contactsRes?.ok || !propertiesRes?.ok || !membersRes?.ok) {
      setFailed(true);
      return;
    }
    const [offersData, contactsData, propertiesData, membersData] = await Promise.all([
      offersRes.json() as Promise<{ offers: Offer[] }>,
      contactsRes.json() as Promise<{ contacts: ContactOption[] }>,
      propertiesRes.json() as Promise<{ products: PropertyOption[] }>,
      membersRes.json() as Promise<{ members: MemberOption[] }>,
    ]);
    setOffers(offersData.offers ?? []);
    setContacts(contactsData.contacts ?? []);
    setProperties((propertiesData.products ?? []).filter((property) => property.tipo === "inmueble"));
    setMembers(membersData.members ?? []);
    setFailed(false);
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const q = new URLSearchParams(window.location.search).get("q"); if (q) setQuery(q); }, []);

  const filtered = useMemo(() => offers.filter((offer) => {
    const text = [
      offer.code,
      offer.propertyCode,
      offer.contactName,
      offer.contactType,
      offer.propertyName,
      offer.advisorName,
      offer.status,
      offer.status === "negociacion" ? "En negociación" : null,
      offer.currency,
      formatMoneyCents(offer.askingPriceCents, offer.currency),
      formatMoneyCents(offer.currentAmountCents, offer.currency),
      String(Math.round(offer.askingPriceCents / 100)),
      String(Math.round(offer.currentAmountCents / 100)),
      offer.updatedAt,
      new Date(offer.updatedAt).toLocaleString("es-MX", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
    ];
    return matchesAllTerms(query, { text, phone: offer.contactPhone });
  }), [offers, query]);

  const openDetail = useCallback(async (offerId: string) => {
    const response = await fetch(`/api/ofertas/${offerId}`).catch(() => null);
    if (!response?.ok) return;
    const data = await response.json() as { offer: Offer };
    setDetail(data.offer);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Comercial · Negociación"
        title="Ofertas"
        description="Vincula propiedades, clientes y asesores; registra cada propuesta y contraoferta."
        actions={<Button onClick={() => setShowCreate(true)} disabled={!contacts.length || !properties.length}><Plus className="mr-1 h-4 w-4" />Nueva oferta</Button>}
      />
      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        <ModuleSearch
          value={query}
          onChange={setQuery}
          placeholder="Buscar folio, cliente, propiedad, asesor, estado o monto…"
          resultCount={filtered.length}
        />

        {failed ? (
          <LoadError message="No se pudieron cargar las ofertas." detail="Reintenta para consultar las negociaciones." onRetry={() => void load()} />
        ) : filtered.length ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {filtered.map((offer) => (
              <Card key={offer.id} data-oferta-id={offer.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle className="truncate text-sm">{offer.propertyName}</CardTitle>
                      <CardDescription className="mt-1">{offer.code}{offer.propertyCode ? ` · ${offer.propertyCode}` : ""}</CardDescription>
                    </div>
                    <Badge className={INSIGHT_TONES[statusTone(offer.status)].chip}>{offer.status === "negociacion" ? "En negociación" : offer.status}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid gap-2 text-sm sm:grid-cols-2">
                    <p><span className="text-muted-foreground">Contacto:</span> {offer.contactName} · {contactTypeLabel(offer.contactType)}</p>
                    <p><span className="text-muted-foreground">Asesor:</span> {offer.advisorName ?? "Sin asignar"}</p>
                    <p><span className="text-muted-foreground">Precio publicado:</span> {formatMoneyCents(offer.askingPriceCents, offer.currency)}</p>
                    <p className="font-semibold"><span className="text-muted-foreground">Última oferta:</span> {formatMoneyCents(offer.currentAmountCents, offer.currency)}</p>
                    <p className="text-xs text-muted-foreground sm:col-span-2">Actualizado: {new Date(offer.updatedAt).toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
                    <a href={`/api/ofertas/${offer.id}/pdf`} className="inline-flex h-9 items-center gap-2 rounded-lg border border-border-strong px-3 text-sm font-semibold hover:bg-accent"><Download className="h-4 w-4" />Seguimiento PDF</a>
                    <Button variant="outline" onClick={() => void openDetail(offer.id)}>Historial</Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-xl border p-10 text-center">
            <Handshake className="h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-medium">Sin ofertas</p>
            <p className="text-xs text-muted-foreground">Selecciona un cliente y una propiedad para iniciar una negociación.</p>
            <Button size="sm" onClick={() => setShowCreate(true)} disabled={!contacts.length || !properties.length}>Crear oferta</Button>
          </div>
        )}
      </div>

      {showCreate && <CreateOfferDialog contacts={contacts} properties={properties} members={members} contactTypeLabels={contactTypeLabels} onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); void load(); }} />}
      {detail && <OfferDetailDialog offer={detail} contactTypeLabels={contactTypeLabels} onClose={() => setDetail(null)} onChanged={() => { void openDetail(detail.id); void load(); }} />}
    </div>
  );
}

function CreateOfferDialog({ contacts, properties, members, contactTypeLabels, onClose, onCreated }: {
  contacts: ContactOption[];
  properties: PropertyOption[];
  members: MemberOption[];
  contactTypeLabels: ContactTypeLabels;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [contactId, setContactId] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [advisorUserId, setAdvisorUserId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const property = properties.find((item) => item.id === propertyId);
  const contactTypeLabel = (type: "cliente" | "prospecto") => type === "cliente" ? contactTypeLabels.cliente : contactTypeLabels.prospecto;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!contactId || !propertyId || busy) return;
    setBusy(true);
    setError("");
    const response = await fetch("/api/ofertas", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ contactId, propertyId, advisorUserId: advisorUserId || null, message: message.trim() || null }),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo crear la oferta.");
      return;
    }
    onCreated();
  }

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4" onClick={onClose}>
      <form onSubmit={(event) => void submit(event)} onClick={(event) => event.stopPropagation()} className="sheet my-auto max-h-[88dvh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border bg-card p-5 shadow-pop" role="dialog" aria-modal="true" aria-label="Nueva oferta">
        <div className="sheet-head flex items-start justify-between gap-3">
          <div><h2 className="text-lg font-semibold">Nueva oferta</h2><p className="text-sm text-muted-foreground">El precio publicado se registra automáticamente como oferta inicial.</p></div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4" /></Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm">Cliente o prospecto
            <select required value={contactId} onChange={(event) => {
              const selectedContact = contacts.find((contact) => contact.id === event.target.value);
              setContactId(event.target.value);
              setAdvisorUserId(selectedContact?.assignedUserId ?? "");
            }} className="h-10 w-full rounded-md border bg-background px-3">
              <option value="">Selecciona un contacto</option>
              {contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name} · {contactTypeLabel(contact.estado === "cliente" ? "cliente" : "prospecto")}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-sm">Propiedad
            <select required value={propertyId} onChange={(event) => {
              setPropertyId(event.target.value);
            }} className="h-10 w-full rounded-md border bg-background px-3">
              <option value="">Selecciona una propiedad</option>
              {properties.map((item) => <option key={item.id} value={item.id}>{item.name}{codeOf(item) ? ` · ${codeOf(item)}` : ""}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-sm">Asesor
            <select value={advisorUserId} onChange={(event) => setAdvisorUserId(event.target.value)} className="h-10 w-full rounded-md border bg-background px-3">
              <option value="">Sin asignar</option>
              {members.map((member) => <option key={member.userId} value={member.userId}>{member.name} · {teamRoleLabel(member.role ?? "member")}</option>)}
            </select>
          </label>
          <div className="space-y-1.5 text-sm"><span>Oferta inicial</span><p className="rounded-md border bg-subtle px-3 py-2">{property ? formatMoneyCents(property.price, property.currency) : "Se tomará del precio publicado"}</p></div>
          <label className="space-y-1.5 text-sm sm:col-span-2">Mensaje inicial / condiciones
            <LimitedTextarea limit={PDF_TEXT_LIMITS.offerMessage} rows={3} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Vigencia, condiciones o contexto de la propuesta" />
          </label>
        </div>
        {property && <p className="rounded-lg bg-subtle p-3 text-sm">Precio publicado: <strong>{formatMoneyCents(property.price, property.currency)}</strong></p>}
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
        <div className="sheet-foot flex justify-end gap-2 border-t pt-4">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button type="submit" disabled={!contactId || !propertyId || busy}>{busy ? "Guardando…" : "Crear oferta"}</Button>
        </div>
      </form>
    </div>
  );
}

function OfferDetailDialog({ offer, contactTypeLabels, onClose, onChanged }: { offer: Offer; contactTypeLabels: ContactTypeLabels; onClose: () => void; onChanged: () => void }) {
  const [kind, setKind] = useState<"contraoferta" | "nota">("contraoferta");
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const contactTypeLabel = offer.contactType === "cliente" ? contactTypeLabels.cliente : contactTypeLabels.prospecto;

  async function addEvent(eventKind: "contraoferta" | "aceptada" | "rechazada" | "nota") {
    setBusy(true);
    setError("");
    const amountCents = eventKind === "contraoferta" ? parseMoneyToCents(amount) : null;
    if (eventKind === "contraoferta" && (amountCents == null || amountCents <= 0)) {
      setBusy(false);
      setError("Escribe un monto válido para la contraoferta.");
      return;
    }
    const response = await fetch(`/api/ofertas/${offer.id}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: eventKind, amountCents, message: message.trim() || null }),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo registrar el movimiento.");
      return;
    }
    setMessage("");
    setAmount("");
    onChanged();
  }

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4" onClick={onClose}>
      <section className="sheet my-auto max-h-[90dvh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-2xl border bg-card p-5 shadow-pop" role="dialog" aria-modal="true" aria-label={`Seguimiento de ${offer.code}`} onClick={(event) => event.stopPropagation()}>
        <header className="sheet-head flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{offer.code} · {offer.status}</p>
            <h2 className="text-lg font-semibold">{offer.propertyName}</h2>
            <p className="text-sm text-muted-foreground">{offer.contactName} ({contactTypeLabel}) · {offer.advisorName ?? "Sin asesor"}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4" /></Button>
        </header>
        <div className="grid gap-3 rounded-lg bg-subtle p-3 text-sm sm:grid-cols-3">
          <p>Precio publicado: <strong>{formatMoneyCents(offer.askingPriceCents, offer.currency)}</strong></p>
          <p>Última oferta: <strong>{formatMoneyCents(offer.currentAmountCents, offer.currency)}</strong></p>
          <a className="inline-flex items-center gap-2 font-semibold underline" href={`/api/ofertas/${offer.id}/pdf`}><Download className="h-4 w-4" /> Descargar seguimiento PDF</a>
        </div>
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Historial cronológico</h3>
          {offer.events?.length ? <ol className="space-y-3">
            {offer.events.map((event) => <li key={event.id} className="border-l-2 border-brand-soft pl-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge variant="outline">{eventLabel(event.kind)}</Badge><time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString("es-MX")}</time></div>
              {event.amountCents != null && <p className="mt-1 font-semibold text-success-text">{formatMoneyCents(event.amountCents, offer.currency)}</p>}
              {event.message && <p className="mt-1 whitespace-pre-wrap text-sm">{event.message}</p>}
            </li>)}
          </ol> : <p className="text-sm text-muted-foreground">Sin movimientos registrados.</p>}
        </section>
        {offer.status === "negociacion" && <section className="space-y-3 rounded-xl border p-3">
          <h3 className="text-sm font-semibold">Registrar movimiento</h3>
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <ChoiceField
              label="Tipo de movimiento"
              value={kind}
              onChange={(next) => setKind(next as typeof kind)}
              options={[
                { value: "contraoferta", label: "Contraoferta" },
                { value: "nota", label: "Nota" },
              ]}
              className="h-10 rounded-md border bg-background px-3 text-sm"
            />
            {kind === "contraoferta" && <Input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={`Monto (${offer.currency})`} />}
          </div>
          <LimitedTextarea limit={PDF_TEXT_LIMITS.offerMessage} rows={2} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Detalle o condiciones de la respuesta" />
          {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="destructive" disabled={busy} onClick={() => void addEvent("rechazada")}>Rechazar</Button>
            <Button variant="outline" disabled={busy} onClick={() => void addEvent("aceptada")}>Aceptar</Button>
            <Button disabled={busy || (kind === "nota" && !message.trim())} onClick={() => void addEvent(kind)}>{busy ? "Guardando…" : kind === "nota" ? "Guardar nota" : "Registrar contraoferta"}</Button>
          </div>
        </section>}
      </section>
    </div>
  );
}
