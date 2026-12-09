"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  Download,
  Mail,
  MessageSquareText,
  MoreHorizontal,
  Phone,
  Search,
  Upload,
  UserPlus,
  X,
  DollarSign,
} from "lucide-react";
import type { ContactDto } from "@/lib/types";
import { cn, formatPhone } from "@/lib/utils";
import { INSIGHT_TONES, type InsightTone } from "@/lib/chart-colors";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ContactAvatar } from "@/components/avatar";
import { MemberPicker } from "@/components/member-picker";
import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { mediumLabel, normalizeMedium } from "@/lib/contact-medium";
import { SOURCE_LABELS, SOURCE_VALUES } from "@/server/contact-source";
import { MediumPicker } from "./medium-picker";
import { priorityRank } from "@/server/leads/priority";
import { PriorityBadge } from "@/components/pipeline/priority-picker";
import { NewContactDialog } from "./new-contact-dialog";
import { ImportContactsDialog } from "./import-contacts-dialog";
import { ScheduleMessageDialog } from "./schedule-message-dialog";
import { PageHeader } from "@/components/page-header";

const STAGE_TONE: Record<string, string> = {
  Customer: "border-emerald-200 bg-emerald-50 text-emerald-700",
  Cliente: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

function stageTone(name: string | null): string {
  if (!name) return "border-border bg-subtle text-text-2";
  return STAGE_TONE[name] ?? "border-border bg-subtle text-text-2";
}

export function ContactsClient() {
  const router = useRouter();
  const [contacts, setContacts] = useState<ContactDto[]>([]);
  const [listFailed, setListFailed] = useState(false);
  /**
   * Clientes es una cartera persistente: un contacto que ya llegó a Cliente
   * sigue aquí aunque su oportunidad se quite del Pipeline.
   */
  const [query, setQuery] = useState("");
  const [openContactId, setOpenContactId] = useState<string | null>(null);
  const [estado, setEstado] = useState<"todos" | "prospecto" | "cliente" | "activo" | "pausado" | "cerrado" | "perdido" | "borrador">("todos");
  const [assignedUserId, setAssignedUserId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<ContactDto | null>(null);
  const [viewing, setViewing] = useState<ContactDto | null>(null);
  const [scheduling, setScheduling] = useState<ContactDto | null>(null);
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);
  const [importando, setImportando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const typed = new URLSearchParams(window.location.search).get("q") ?? inputRef.current?.value ?? "";
    const contactId = new URLSearchParams(window.location.search).get("contact");
    if (typed) {
      setQuery(typed);
      if (inputRef.current) inputRef.current.value = typed;
    }
    if (contactId) setOpenContactId(contactId);
  }, []);

  const refetch = useCallback(async () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (openContactId) params.set("contactId", openContactId);
    if (estado === "borrador") params.set("draft", "true");
    else if (estado !== "todos") params.set("estado", estado);
    if (assignedUserId) params.set("assignedUserId", assignedUserId);
    if (showArchived) params.set("archived", "true");
    const res = await fetch(`/api/contacts?${params}`).catch(() => null);
    if (!res?.ok) {
      setListFailed(true);
      return;
    }
    const data = (await res.json()) as { contacts: ContactDto[] };
    setListFailed(false);
    setContacts(
      [...data.contacts].sort(
        (a, b) => priorityRank(a.priority ?? null) - priorityRank(b.priority ?? null)
      )
    );
  }, [query, estado, assignedUserId, showArchived, openContactId]);

  useEffect(() => {
    const t = setTimeout(() => void refetch(), 250);
    return () => clearTimeout(t);
  }, [refetch]);

  useEffect(() => {
    if (!openContactId) return;
    const linkedContact = contacts.find((contact) => contact.id === openContactId);
    if (!linkedContact) return;
    setViewing(linkedContact);
    setOpenContactId(null);
  }, [contacts, openContactId]);

  async function patch(id: string, body: Record<string, unknown>): Promise<boolean> {
    const response = await fetch(`/api/contacts/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!response?.ok) return false;
    void refetch();
    return true;
  }

  async function deleteContact(id: string, name: string) {
    if (!confirm(`¿Eliminar cliente "${name}"? Esta accion no se puede deshacer.`)) return;
    await fetch(`/api/contacts/${id}`, { method: "DELETE" }).catch(() => null);
    void refetch();
  }

  // Cerrar menú al hacer click fuera
  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menuOpen]);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Comercial · Clientes"
        title="Clientes"
        actions={
          <>
            <Button size="sm" onClick={() => setCreando(true)}>
              <UserPlus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Nuevo cliente
            </Button>
            <Button size="sm" variant="outline" onClick={() => setImportando(true)}>
              <Upload className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Importar
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const params = new URLSearchParams();
                if (query.trim()) params.set("q", query.trim());
                if (estado === "borrador") params.set("draft", "true");
                else if (estado !== "todos") params.set("estado", estado);
                if (showArchived) params.set("archived", "true");
                window.open(`/api/contacts/export?${params}`, "_blank");
              }}
            >
              <Download className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Exportar
            </Button>
          </>
        }
      >
        <div className="mt-3 flex flex-wrap items-center gap-2 sm:justify-end sm:gap-3">
          <label className="flex items-center gap-2 text-xs text-text-2">
            Estado
            <select
              aria-label="Filtrar por estado"
              value={estado}
              onChange={(event) => setEstado(event.target.value as typeof estado)}
            >
              <option value="todos">Todos</option>
              <option value="prospecto">Prospecto</option>
              <option value="cliente">Todos los clientes</option>
              <option value="activo">Cliente activo</option>
              <option value="pausado">Cliente pausado</option>
              <option value="cerrado">Cliente cerrado</option>
              <option value="perdido">Cliente perdido</option>
              <option value="borrador">Borradores</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-text-2">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="accent-primary"
            />
            Ver archivados
          </label>
          <MemberPicker label="Filtrar responsable" emptyLabel="Todos" value={assignedUserId} onChange={setAssignedUserId} />
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              ref={inputRef}
              placeholder="Buscar por nombre o teléfono…"
              aria-label="Buscar cliente"
              defaultValue=""
              onChange={(e) => setQuery(e.target.value)}
              className="w-full pl-8 sm:w-72"
            />
          </div>
        </div>
      </PageHeader>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {listFailed && contacts.length === 0 ? (
          <LoadError
            message="No se pudo leer la cartera."
            detail="«Aún no hay clientes» sería otra cosa: la lista no llegó. Reintenta y, si sigue, avisa."
            onRetry={() => void refetch()}
          />
        ) : contacts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            {query.trim() ? (
              <>
                <p className="text-sm font-medium">Sin resultados</p>
                <p className="max-w-sm text-xs text-muted-foreground">
                  Nadie coincide con «{query.trim()}» entre los clientes.
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium">Aún no hay clientes</p>
                <p className="max-w-sm text-xs text-muted-foreground">
                  Los clientes aparecen aquí cuando su trato llega a la etapa
                  «Cliente» del Pipeline, o cuando los registras directamente.
                </p>
              </>
            )}
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {contacts.map((c) => {
              const med = mediumLabel(c.medium, c.mediumDetail);
              const email = typeof c.ficha?.email === "string" ? c.ficha.email : null;
              const channelLabel = CHANNEL_LABEL[c.channel as Channel] ?? c.channel;
              const money = formatMoneyCents(c.amountCents, "MXN");
              return (
                <li
                  key={c.id}
                  className="group relative flex h-full min-h-[330px] flex-col rounded-xl border bg-card p-5 shadow-sm transition-shadow hover:shadow-md"
                >
                  {/* Menú de acciones */}
                  <div className="absolute right-2 top-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      aria-label="Acciones"
                      onClick={() => setMenuOpen(menuOpen === c.id ? null : c.id)}
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-accent"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                    {menuOpen === c.id && (
                      <div className="absolute right-0 top-8 z-20 w-44 rounded-md border bg-card py-1 shadow-lg">
                        <button
                          type="button"
                          onClick={() => { setMenuOpen(null); setEditing(c); }}
                          className="w-full px-3 py-1.5 text-left text-sm hover:bg-accent"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => { setMenuOpen(null); setScheduling(c); }}
                          className="w-full px-3 py-1.5 text-left text-sm hover:bg-accent"
                        >
                          Programar mensaje
                        </button>
                        <Link href={`/inbox?contact=${c.id}`} className="block px-3 py-1.5 text-sm hover:bg-accent">
                          Abrir conversación
                        </Link>
                        <button
                          type="button"
                          onClick={() => { setMenuOpen(null); void patch(c.id, { archived: !c.archivedAt }); }}
                          className="w-full px-3 py-1.5 text-left text-sm hover:bg-accent"
                        >
                          {c.archivedAt ? "Desarchivar" : "Archivar"}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setMenuOpen(null); void deleteContact(c.id, c.name); }}
                          className="w-full px-3 py-1.5 text-left text-sm text-destructive hover:bg-accent"
                        >
                          Eliminar cliente
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Avatar + nombre + etapa */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setViewing(c)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setViewing(c);
                      }
                    }}
                    className="flex min-h-[130px] cursor-pointer flex-col items-center gap-2 pb-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ContactAvatar name={c.name} seed={c.id} size="lg" />
                    <h3 className="w-full truncate text-center text-sm font-semibold" title={c.name}>
                      {c.name}
                    </h3>
                    {c.stageName && (
                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${stageTone(c.stageName)}`}>
                        {c.stageName}
                      </span>
                    )}
                    {c.priority && <PriorityBadge value={c.priority} />}
                  </div>

                  {/* Datos de contacto */}
                  <div className="min-h-[76px] space-y-1.5 border-t pt-3 text-xs text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <Phone className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{c.phone ? formatPhone(c.phone) : "—"}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Mail className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{email ?? "—"}</span>
                    </div>
                    {money && (
                      <div className="flex items-center gap-2">
                        <DollarSign className="h-3.5 w-3.5 shrink-0" />
                        <span className="font-medium text-foreground">{money}</span>
                      </div>
                    )}
                  </div>

                  {/* Footer: canal + medio + fuente + acciones rápidas */}
                  <div className="mt-auto flex min-h-[68px] items-center justify-between border-t pt-3">
                    <div className="flex flex-wrap gap-1">
                      <Badge variant="secondary" className="text-[10px]">{channelLabel}</Badge>
                      {med && <Badge variant="outline" className="text-[10px]">{med}</Badge>}
                      {c.source?.source === "capturada" && (
                        <Badge variant="outline" className="text-[10px]">
                          {SOURCE_LABELS[c.source.value]}
                        </Badge>
                      )}
                      <Badge variant={c.assignedUserName ? "warning" : "secondary"} className="text-[10px]">Responsable: {c.assignedUserName ?? "Sin asignar"}</Badge>
                      <Badge variant="outline" data-estado={c.estado ?? "prospecto"} className="text-[10px]">
                        {c.estado === "cliente" ? `Cliente ${c.customerStatus ?? "activo"}` : "Prospecto"}
                      </Badge>
                      {c.isDraft && <Badge variant="warning" className="text-[10px]">Borrador</Badge>}
                      {c.archivedAt && <Badge variant="secondary" className="text-[10px]">Archivado</Badge>}
                    </div>
                    <div className="flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label="Programar mensaje"
                        title="Programar mensaje"
                        onClick={() => setScheduling(c)}
                      >
                        <CalendarClock className="h-3.5 w-3.5" />
                      </Button>
                      <Link href={`/inbox?contact=${c.id}`}>
                        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Abrir conversación">
                          <MessageSquareText className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {editing && (
        <EditDialog
          contact={editing}
          onClose={() => setEditing(null)}
          onSave={async (patchBody) => {
            if (!await patch(editing.id, patchBody)) throw new Error("No se pudo guardar el cliente.");
            setEditing(null);
          }}
        />
      )}

      {viewing && (
        <ContactDetailDialog
          contact={viewing}
          onClose={() => setViewing(null)}
          onNoteAdded={() => void refetch()}
          onEdit={(contact) => { setViewing(null); setEditing(contact); }}
          onSchedule={(contact) => { setViewing(null); setScheduling(contact); }}
        />
      )}

      {scheduling && (
        <ScheduleMessageDialog
          contact={scheduling}
          onClose={() => setScheduling(null)}
        />
      )}

      {importando && (
        <ImportContactsDialog
          onClose={() => setImportando(false)}
          onImported={() => void refetch()}
        />
      )}

      {creando && (
        <NewContactDialog
          onClose={() => setCreando(false)}
          onCreated={() => {
            setCreando(false);
            void refetch();
          }}
          onOpenExisting={(contactId) => {
            setCreando(false);
            router.push(`/inbox?contact=${contactId}`);
          }}
        />
      )}
    </div>
  );
}

type ContactDetailResponse = {
  contact: ContactDto;
  stage: { id: string; name: string; kind: string; position: number } | null;
  lead: { id: string } | null;
};

type ContactNoteEntry = {
  id: string;
  body: string;
  source: string;
  createdBy: string | null;
  createdAt: string | Date;
};

function noteSourceLabel(source: string): string {
  if (source === "ai" || source === "bot") return "IA";
  if (source === "sistema") return "Sistema";
  if (source === "legacy") return "Anterior";
  return "Manual";
}

function noteDate(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? "Fecha desconocida"
    : date.toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
}

function ContactDetailDialog({
  contact: initial,
  onClose,
  onNoteAdded,
  onEdit,
  onSchedule,
}: {
  contact: ContactDto;
  onClose: () => void;
  onNoteAdded: () => void;
  onEdit: (contact: ContactDto) => void;
  onSchedule: (contact: ContactDto) => void;
}) {
  const [detail, setDetail] = useState<ContactDetailResponse | null>(null);
  const [noteHistory, setNoteHistory] = useState<ContactNoteEntry[]>([]);
  const [notesLoading, setNotesLoading] = useState(true);
  const [newNote, setNewNote] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState("");
  const [error, setError] = useState("");
  const [optInAt, setOptInAt] = useState<string | null>(initial.waMarketingOptInAt ?? null);
  const [optInBusy, setOptInBusy] = useState(false);
  const [optInError, setOptInError] = useState("");
  useEffect(() => {
    let active = true;
    fetch(`/api/contacts/${initial.id}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("No se pudo cargar la ficha del contacto.");
        return await res.json() as ContactDetailResponse;
      })
      .then((data) => { if (active) setDetail(data); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "Error de conexión."); });
    return () => { active = false; };
  }, [initial.id]);
  useEffect(() => {
    if (detail) setOptInAt(detail.contact.waMarketingOptInAt ?? null);
  }, [detail]);
  useEffect(() => {
    let active = true;
    fetch(`/api/contacts/${initial.id}/notes`)
      .then((res) => res.ok ? res.json() as Promise<{ notes: ContactNoteEntry[] }> : null)
      .then((data) => { if (active && data) setNoteHistory(data.notes ?? []); })
      .catch(() => undefined)
      .finally(() => { if (active) setNotesLoading(false); });
    return () => { active = false; };
  }, [initial.id]);

  const contact = detail?.contact ?? initial;

  async function toggleOptIn(next: boolean) {
    setOptInBusy(true);
    setOptInError("");
    const response = await fetch(`/api/contacts/${contact.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ waMarketingOptIn: next }),
    }).catch(() => null);
    setOptInBusy(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setOptInError(data?.error?.message ?? "No se pudo actualizar el consentimiento.");
      return;
    }
    setOptInAt(next ? new Date().toISOString() : null);
  }

  async function agregarNota() {
    const body = newNote.trim();
    if (!body || noteSaving) return;
    setNoteSaving(true);
    setNoteError("");
    const response = await fetch(`/api/contacts/${contact.id}/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body }),
    }).catch(() => null);
    setNoteSaving(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setNoteError(data?.error?.message ?? "No se pudo agregar la nota.");
      return;
    }
    const data = await response.json() as { note: ContactNoteEntry };
    setNoteHistory((current) => [...current, data.note].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
    setNewNote("");
    onNoteAdded();
  }
  const ficha = contact.ficha ?? {};
  const fichaEntries = Object.entries(ficha).filter(([key]) => key !== "email");
  const email = typeof ficha.email === "string" ? ficha.email : null;
  const medium = mediumLabel(contact.medium, contact.mediumDetail);
  const channelLabel = CHANNEL_LABEL[contact.channel as Channel] ?? contact.channel;
  const money = formatMoneyCents(contact.amountCents, "MXN");

  const stageName = detail?.stage?.name ?? contact.stageName ?? "";
  const stageTone: InsightTone = /perdid|cancel|archiv/i.test(stageName)
    ? "critical"
    : /ganad|cerrad|complet/i.test(stageName)
      ? "positive"
      : /negoci|visita|calificad|seguimient/i.test(stageName)
        ? "attention"
        : "neutral";
  const priorityTone: InsightTone =
    contact.priority === "alta" ? "critical" : contact.priority === "media" ? "attention" : "neutral";
  const statusTone: InsightTone = contact.archivedAt || contact.customerStatus === "perdido"
    ? "critical"
    : contact.customerStatus === "cerrado"
      ? "neutral"
      : contact.customerStatus === "pausado"
        ? "attention"
        : "positive";
  const sourceTone: InsightTone =
    contact.source?.source === "capturada" ? "positive" : contact.source ? "attention" : "neutral";
  const consentTone: InsightTone = optInAt ? "positive" : "attention";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Ficha de ${contact.name}`}
        className="form-dialog-shell my-auto max-w-5xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="form-dialog-header">
          <div className="flex min-w-0 items-center gap-3">
            <ContactAvatar name={contact.name} seed={contact.id} size="lg" />
            <div className="min-w-0">
              <h2 className="form-dialog-title truncate">{contact.name}</h2>
              <p className="text-sm text-muted-foreground">Ficha del cliente</p>
            </div>
          </div>
          <button type="button" aria-label="Cerrar ficha" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="form-dialog-scroll space-y-4">
        {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
        {!detail && !error && <p className="mb-3 text-sm text-muted-foreground">Cargando datos completos…</p>}

        <section className="form-dialog-section">
        <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
          <DetailField label="Teléfono" value={contact.phone ? formatPhone(contact.phone) : null} />
          <DetailField label="Correo" value={email} />
          <DetailField label="Etapa" value={stageName || null} tone={stageTone} />
          <DetailField label="Canal" value={channelLabel} />
          <DetailField label="Medio de contacto" value={medium} />
          <DetailField label="Monto" value={money} tone={contact.amountCents != null ? "positive" : "neutral"} />
          <DetailField label="Fuente" value={contact.source ? `${SOURCE_LABELS[contact.source.value]} · ${contact.source.source === "capturada" ? "capturada" : "deducida"}` : null} tone={sourceTone} />
          {contact.source?.value === "compra" && (
            <>
              <DetailField label="Producto comprado" value={contact.purchaseProduct ?? null} />
              <DetailField
                label="Fecha de compra"
                value={contact.purchaseDate ? contact.purchaseDate.slice(0, 10) : null}
              />
              <DetailField
                label="Monto de compra"
                value={
                  contact.purchaseAmountCents != null
                    ? formatMoneyCents(contact.purchaseAmountCents, "MXN")
                    : null
                }
              />
            </>
          )}
          <DetailField label="Prioridad" value={contact.priority ?? null} tone={priorityTone} />
          <DetailField label="Estado" value={contact.archivedAt ? "Archivado" : contact.estado === "cliente" ? contact.customerStatus ?? "Activo" : "Prospecto"} tone={statusTone} />
          <DetailField label="Responsable" value={contact.assignedUserName ?? "Sin asignar"} />
        </dl>
        </section>

        <div
          className={cn(
            "form-dialog-section mt-4",
            optInAt ? "border-success-soft bg-success-tint" : "border-warning-soft bg-warning-tint"
          )}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                Consentimiento de WhatsApp
              </h3>
              <p className={cn("mt-1 text-sm font-medium", INSIGHT_TONES[consentTone].text)}>
                {optInAt
                  ? `Autorizó promociones por WhatsApp el ${new Date(optInAt).toLocaleDateString("es-MX")}${contact.waMarketingOptInSource ? ` · ${contact.waMarketingOptInSource}` : ""}.`
                  : "Sin autorización para promociones por WhatsApp."}
              </p>
              <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                Se exige para plantillas de marketing fuera de la ventana de
                24 h. Regístralo solo si el contacto lo autorizó.
              </p>
            </div>
            <Button
              variant={optInAt ? "outline" : "secondary"}
              size="sm"
              disabled={optInBusy}
              onClick={() => void toggleOptIn(!optInAt)}
            >
              {optInBusy ? "Guardando…" : optInAt ? "Revocar" : "Registrar autorización"}
            </Button>
          </div>
          {optInError && <p role="alert" className="mt-2 text-xs text-destructive">{optInError}</p>}
        </div>

        <div className="form-dialog-section mt-4 space-y-3" data-contact-note-history>
          <h3 className="text-xs font-semibold uppercase text-muted-foreground">Historial de notas</h3>
          <div className="space-y-2">
            <label className="sr-only" htmlFor="contact-detail-new-note">Registrar nota en el historial</label>
            <Textarea
              id="contact-detail-new-note"
              rows={2}
              maxLength={4000}
              value={newNote}
              onChange={(event) => setNewNote(event.target.value)}
              placeholder="Escribe una nota para agregarla al historial…"
            />
            <div className="flex justify-end">
              <Button type="button" size="sm" disabled={!newNote.trim() || noteSaving} onClick={() => void agregarNota()}>
                {noteSaving ? "Guardando nota…" : "Registrar nota"}
              </Button>
            </div>
            {noteError && <p role="alert" className="text-xs text-danger-text">{noteError}</p>}
          </div>
          {notesLoading ? <p className="text-xs text-muted-foreground">Cargando historial…</p> : noteHistory.length === 0 ? (
            <p className="text-xs text-muted-foreground">Aún no hay notas.</p>
          ) : (
            <ol className="space-y-3">
              {noteHistory.map((note) => (
                <li key={note.id} className="border-l-2 border-brand-soft pl-3">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="rounded-full border border-info-soft bg-info-tint px-2 py-0.5 font-medium text-info-text">{noteSourceLabel(note.source)}</span>
                    <time dateTime={new Date(note.createdAt).toISOString()}>{noteDate(note.createdAt)}</time>
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-foreground">{note.body}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
        {fichaEntries.length > 0 && (
          <div className="form-dialog-section mt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Información adicional</h3>
            <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
              {fichaEntries.map(([key, value]) => (
                <DetailField key={key} label={key} value={String(value)} />
              ))}
            </dl>
          </div>
        )}
        </div>

        <footer className="form-dialog-footer flex-wrap">
          <Button variant="outline" onClick={() => onSchedule(contact)}>
            <CalendarClock className="mr-2 h-4 w-4" />Programar mensaje
          </Button>
          <Link href={`/inbox?contact=${contact.id}`}>
            <Button variant="outline"><MessageSquareText className="mr-2 h-4 w-4" />Abrir conversación</Button>
          </Link>
          <Button onClick={() => onEdit(contact)}>Editar cliente</Button>
        </footer>
      </section>
    </div>
  );
}

function DetailField({ label, value, tone }: { label: string; value: string | null; tone?: InsightTone }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("break-words text-sm", tone && value ? INSIGHT_TONES[tone].text : "text-foreground")}>
        {value || "Sin capturar"}
      </dd>
    </div>
  );
}

function EditDialog({
  contact,
  onClose,
  onSave,
}: {
  contact: ContactDto;
  onClose: () => void;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const [name, setName] = useState(contact.name);
  const [tipo, setTipo] = useState<"cliente" | "prospecto">(contact.estado ?? "prospecto");
  const [priority, setPriority] = useState(contact.priority ?? "");
  const [customerStatus, setCustomerStatus] = useState<"activo" | "pausado" | "cerrado" | "perdido">(contact.customerStatus ?? "activo");
  const [commissionPercent, setCommissionPercent] = useState(
    contact.commissionRateBps == null ? "" : String(contact.commissionRateBps / 100)
  );
  const [tab, setTab] = useState<"datos" | "contrato" | "seguimiento" | "detalle">("datos");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [phone, setPhone] = useState(contact.phone ?? "");
  const [assignedUserId, setAssignedUserId] = useState<string | null>(contact.assignedUserId ?? null);
  const [email, setEmail] = useState(((contact.ficha as Record<string, unknown>)?.email as string) ?? "");
  const [rfc, setRfc] = useState(contact.rfc ?? "");
  const [address, setAddress] = useState(contact.address ?? "");
  const [birthDate, setBirthDate] = useState(() => {
    const fecha = contact.birthDate ? new Date(contact.birthDate) : null;
    return fecha && !Number.isNaN(fecha.getTime()) ? fecha.toISOString().slice(0, 10) : "";
  });
  const [birthPlace, setBirthPlace] = useState(contact.birthPlace ?? "");
  const [occupation, setOccupation] = useState(contact.occupation ?? "");
  const [maritalStatus, setMaritalStatus] = useState(contact.maritalStatus ?? "");
  const [interests, setInterests] = useState(((contact.ficha as Record<string, unknown>)?.interests as string) ?? "");
  const originalEmail = ((contact.ficha as Record<string, unknown>)?.email as string) ?? "";
  const originalInterests = ((contact.ficha as Record<string, unknown>)?.interests as string) ?? "";
  const [medium, setMedium] = useState(contact.medium ?? "");
  const [mediumDetail, setMediumDetail] = useState(contact.mediumDetail ?? "");
  // La fuente deducida ("desconocida") no se puede elegir: o la captura el
  // dueño o sigue sin identificar.
  const [source, setSource] = useState(
    contact.source?.source === "capturada" ? contact.source.value : ""
  );
  const [purchaseProduct, setPurchaseProduct] = useState(contact.purchaseProduct ?? "");
  const [purchaseDate, setPurchaseDate] = useState(
    contact.purchaseDate ? contact.purchaseDate.slice(0, 10) : ""
  );
  const [purchaseAmount, setPurchaseAmount] = useState(
    contact.purchaseAmountCents != null ? (contact.purchaseAmountCents / 100).toFixed(2) : ""
  );
  const compraParse = purchaseAmount.trim() ? parseMoneyToCents(purchaseAmount) : null;
  const compraInvalida = purchaseAmount.trim().length > 0 && compraParse === null;
  const listo = Boolean(name.trim()) && normalizeMedium({ medium, mediumDetail }).ok && !compraInvalida;

  async function guardar(borrador = false) {
    if (!listo && !borrador) return;
    setSaving(true);
    setSaveError("");
    const patch: Record<string, unknown> = {
      name: borrador ? name.trim() || `Borrador ${new Date().toLocaleDateString("es-MX")}` : name.trim(),
      estado: tipo,
      priority: priority || null,
      isDraft: borrador,
    };
    if (tipo === "cliente") patch.customerStatus = customerStatus;
    patch.commissionRateBps = commissionPercent.trim()
      ? Math.round(Math.max(0, Math.min(100, Number(commissionPercent))) * 100)
      : null;
    if (phone !== (contact.phone ?? "")) patch.phone = phone || null;
    patch.rfc = rfc.trim() || null;
    patch.address = address.trim() || null;
    patch.birthDate = birthDate.trim() || null;
    patch.birthPlace = birthPlace.trim() || null;
    patch.occupation = occupation.trim() || null;
    patch.maritalStatus = maritalStatus.trim() || null;
    if (assignedUserId !== (contact.assignedUserId ?? null)) patch.assignedUserId = assignedUserId;
    patch.medium = medium || null;
    patch.mediumDetail = medium === "red_social" ? mediumDetail || null : null;
    patch.source = source || null;
    if (source === "compra") {
      patch.purchaseProduct = purchaseProduct.trim() || null;
      patch.purchaseDate = purchaseDate || null;
      patch.purchaseAmountCents = compraParse;
    }
    const ficha: Record<string, unknown> = {};
    if (email !== originalEmail) ficha.email = email || null;
    if (interests !== originalInterests) ficha.interests = interests || null;
    if (Object.keys(ficha).length > 0) patch.ficha = ficha;
    try {
      await onSave(patch);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "No se pudo guardar el cliente.");
    } finally {
      setSaving(false);
    }
  }

  const tabs = [
    { id: "datos" as const, label: "Datos básicos" },
    { id: "contrato" as const, label: "Datos del contrato" },
    { id: "seguimiento" as const, label: "Seguimiento" },
    { id: "detalle" as const, label: "Detalle" },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        className="form-dialog-shell my-auto max-w-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="form-dialog-header">
          <div>
            <h3 className="form-dialog-title">Editar cliente</h3>
            <p className="mt-1 text-sm text-muted-foreground">{contact.name} · {contact.stageName || "Sin etapa"}</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="form-dialog-tabs" role="tablist" aria-label="Secciones del cliente">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className="form-dialog-tab"
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="form-dialog-scroll space-y-4">
        <div className={tab === "datos" ? "space-y-3" : "hidden"}>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-name">
              Nombre
            </label>
            <Input
              id="edit-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-phone">
              Teléfono
            </label>
            <Input
              id="edit-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="521XXXXXXXXXX"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-tipo">
              Tipo de contacto
            </label>
            <select
              id="edit-tipo"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as "cliente" | "prospecto")}
              className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
              data-contact-tipo
            >
              <option value="prospecto">Prospecto</option>
              <option value="cliente">Cliente</option>
            </select>
            <p className="text-xs text-muted-foreground">
              Al guardar, su oportunidad se coloca en el pipeline de {tipo === "cliente" ? "clientes" : "prospectos"}.
            </p>
          </div>
          {tipo === "cliente" && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="edit-customer-status">Estado del cliente</label>
              <select id="edit-customer-status" value={customerStatus} onChange={(e) => setCustomerStatus(e.target.value as typeof customerStatus)} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
                <option value="activo">Activo</option><option value="pausado">Pausado</option><option value="cerrado">Cerrado</option><option value="perdido">Perdido</option>
              </select>
            </div>
          )}
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-priority">Prioridad</label>
            <select id="edit-priority" value={priority} onChange={(e) => setPriority(e.target.value)} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
              <option value="">Sin prioridad</option><option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-commission">Comisión honoraria del cliente (%)</label>
            <Input
              id="edit-commission"
              type="number"
              min={0}
              max={100}
              step={0.1}
              value={commissionPercent}
              onChange={(event) => setCommissionPercent(event.target.value)}
              placeholder="Usar comisión general"
            />
            <p className="text-xs text-muted-foreground">Déjalo vacío para usar la comisión general configurada en Ajustes.</p>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-email">
              Correo electrónico
            </label>
            <Input
              id="edit-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="correo@ejemplo.com"
            />
          </div>
        </div>
        <div className={tab === "contrato" ? "space-y-3" : "hidden"}>
          <p className="text-xs text-muted-foreground">Estos datos se colocan solos en las plantillas de contratos.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="edit-rfc">RFC</label>
              <Input id="edit-rfc" value={rfc} onChange={(event) => setRfc(event.target.value)} placeholder="XAXX010101000" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="edit-birthdate">Fecha de nacimiento</label>
              <Input id="edit-birthdate" type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <label className="text-sm font-medium" htmlFor="edit-address">Domicilio</label>
              <Input id="edit-address" value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Calle, número, colonia, CP, ciudad" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="edit-birthplace">Lugar de nacimiento</label>
              <Input id="edit-birthplace" value={birthPlace} onChange={(event) => setBirthPlace(event.target.value)} placeholder="Tijuana, Baja California" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="edit-occupation">Ocupación</label>
              <Input id="edit-occupation" value={occupation} onChange={(event) => setOccupation(event.target.value)} placeholder="Empleada" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="edit-marital">Estado civil</label>
              <select id="edit-marital" value={maritalStatus} onChange={(event) => setMaritalStatus(event.target.value)} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
                <option value="">Sin capturar</option>
                <option value="Soltera">Soltera</option>
                <option value="Casada">Casada</option>
                <option value="Divorciada">Divorciada</option>
                <option value="Viuda">Viuda</option>
                <option value="Soltero">Soltero</option>
                <option value="Casado">Casado</option>
                <option value="Divorciado">Divorciado</option>
                <option value="Viudo">Viudo</option>
              </select>
            </div>
          </div>
        </div>
        <div className={tab === "seguimiento" ? "space-y-3" : "hidden"}>
          <MemberPicker
            value={assignedUserId}
            onChange={setAssignedUserId}
            label="Responsable del cliente"
            emptyLabel="Sin asignar"
          />
          <MediumPicker
            idPrefix="edit"
            medium={medium}
            mediumDetail={mediumDetail}
            onChange={(next) => {
              setMedium(next.medium);
              setMediumDetail(next.mediumDetail);
            }}
          />
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-source">
              Fuente
            </label>
            <select
              id="edit-source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
            >
              <option value="">Sin identificar</option>
              {SOURCE_VALUES.map((v) => (
                <option key={v} value={v}>
                  {SOURCE_LABELS[v]}
                </option>
              ))}
            </select>
          </div>
          {source === "compra" && (
            <div className="space-y-3 rounded-lg border p-3">
              <p className="text-xs font-semibold uppercase text-muted-foreground">
                Detalle de la compra
              </p>
              <div className="space-y-1.5">
                <label className="text-sm font-medium" htmlFor="edit-purchase-product">
                  Producto
                </label>
                <Input
                  id="edit-purchase-product"
                  value={purchaseProduct}
                  onChange={(e) => setPurchaseProduct(e.target.value)}
                  placeholder="Ej: Cámara de seguridad x4"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium" htmlFor="edit-purchase-date">
                    Fecha
                  </label>
                  <Input
                    id="edit-purchase-date"
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium" htmlFor="edit-purchase-amount">
                    Monto (MXN)
                  </label>
                  <Input
                    id="edit-purchase-amount"
                    inputMode="decimal"
                    value={purchaseAmount}
                    onChange={(e) => setPurchaseAmount(e.target.value)}
                    placeholder="12,500.00"
                  />
                </div>
              </div>
              {compraInvalida && (
                <p className="text-xs text-danger-text">
                  No reconozco ese monto. Escríbelo como 12500 o 12,500.00
                </p>
              )}
            </div>
          )}
        </div>
        <div className={tab === "detalle" ? "space-y-3" : "hidden"}>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-interests">
              Intereses / Servicios de interés
            </label>
            <Textarea
              id="edit-interests"
              rows={2}
              value={interests}
              onChange={(e) => setInterests(e.target.value)}
              placeholder="Ej: Interesado en productos premium, servicio de entrega..."
            />
          </div>
        </div>
        </div>
        {saveError && <p role="alert" className="form-status--danger mx-5 mb-3 rounded-xl border px-4 py-3 text-sm">{saveError}</p>}
        <div className="form-dialog-footer">
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            {tab !== "datos" && <Button variant="outline" onClick={() => setTab(tabs[tabs.findIndex((item) => item.id === tab) - 1]!.id)}>Anterior</Button>}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" disabled={saving} onClick={() => void guardar(true)}>Guardar como borrador</Button>
            {tab !== "detalle" ? (
              <Button onClick={() => setTab(tabs[tabs.findIndex((item) => item.id === tab) + 1]!.id)}>Siguiente</Button>
            ) : (
              <Button disabled={saving || !listo} onClick={() => void guardar()}>
                {saving ? "Guardando…" : "Guardar cambios"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
