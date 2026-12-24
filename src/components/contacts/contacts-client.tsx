"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  Download,
  Mail,
  MessageSquareText,
  MoreHorizontal,
  Phone,
  Upload,
  UserCheck,
  UserPlus,
  X,
  DollarSign,
} from "lucide-react";
import type { ContactDto } from "@/lib/types";
import { CONTACT_TYPE_PIPELINES, contactTypeOptions, type ContactType, type ContactTypeLabels } from "@/lib/contact-type-labels";
import { cn, formatPhone } from "@/lib/utils";
import { INSIGHT_TONES, type InsightTone } from "@/lib/chart-colors";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ContactAvatar } from "@/components/avatar";
import { MemberPicker } from "@/components/member-picker";
import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChoiceField } from "@/components/ui/choice-field";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { mediumLabel, normalizeMedium } from "@/lib/contact-medium";
import { SOURCE_LABELS, SOURCE_VALUES } from "@/server/contact-source";
import { cleanContractData, contractFieldsFromContact, type ContractData } from "@/lib/contract-client-data";
import { camposPendientes, SECCIONES_CONTRATO } from "@/server/contratos/plantilla-corretaje";
import { ContactTags } from "./contact-tags";
import { ContractDataFields } from "./contract-data-fields";
import { MediumPicker } from "./medium-picker";
import { priorityRank } from "@/server/leads/priority";
import { PriorityBadge } from "@/components/pipeline/priority-picker";
import { NewContactDialog } from "./new-contact-dialog";
import { ImportContactsDialog } from "./import-contacts-dialog";
import { InspectorPanel } from "@/components/inspector-panel";
import { ScheduleMessageDialog } from "./schedule-message-dialog";
import { PageHeader } from "@/components/page-header";
import { ModuleSearch } from "@/components/module-search";
import { canManageTeam } from "@/lib/auth/team-roles";
import { useContactTypeLabels } from "./use-contact-type-labels";
import { confirmAction, showProblem } from "@/components/ui/confirm";

const STAGE_TONE: Record<string, string> = {
  Customer: "border-success-soft bg-success-tint text-success-text",
  Cliente: "border-success-soft bg-success-tint text-success-text",
};

function stageTone(name: string | null): string {
  if (!name) return "border-border bg-subtle text-text-2";
  return STAGE_TONE[name] ?? "border-border bg-subtle text-text-2";
}

/** Clientes y Prospectos comparten pantalla; solo cambia a quién listan y cómo lo nombran. */
const MODULES = {
  cliente: {
    module: "Operación · Clientes",
    title: "Clientes",
    singular: "cliente",
    plural: "clientes",
    search: "Buscar cliente, teléfono, RFC o estado…",
    empty: "Los clientes aparecen aquí cuando conviertes a un prospecto, cuando su trato se gana en el Pipeline o cuando los registras directamente.",
  },
  prospecto: {
    module: "Operación · Prospectos",
    title: "Prospectos",
    singular: "prospecto",
    plural: "prospectos",
    search: "Buscar prospecto, teléfono o nota…",
    empty: "Aquí llegan solos quienes llenan un formulario de la web o la página de un asesor, y quienes escriben a la Bandeja.",
  },
} as const;

type Estado = keyof typeof MODULES;

export function ContactsClient({ role, estado }: { role: string; estado: Estado }) {
  const copy = MODULES[estado];
  const isAdmin = canManageTeam(role);
  const contactTypeLabels = useContactTypeLabels();
  const router = useRouter();
  const [contacts, setContacts] = useState<ContactDto[]>([]);
  const [listFailed, setListFailed] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const nextCursorRef = useRef<string | null>(null);
  const activeListRequest = useRef<AbortController | null>(null);
  /**
   * Clientes es una cartera persistente: un contacto que ya llegó a Cliente
   * sigue aquí aunque su oportunidad se quite del Pipeline.
   */
  const [query, setQuery] = useState("");
  const [openContactId, setOpenContactId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ContactDto | null>(null);
  const [viewing, setViewing] = useState<ContactDto | null>(null);
  const [scheduling, setScheduling] = useState<ContactDto | null>(null);
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);
  const [importando, setImportando] = useState(false);
  const [converting, setConverting] = useState<string | null>(null);
  const [converted, setConverted] = useState<{ id: string; name: string } | null>(null);
  const [convertError, setConvertError] = useState("");

  useEffect(() => {
    const contactId = new URLSearchParams(window.location.search).get("contact");
    if (contactId) setOpenContactId(contactId);
  }, []);

  const refetch = useCallback(async (append = false) => {
    activeListRequest.current?.abort();
    const controller = new AbortController();
    activeListRequest.current = controller;
    const params = new URLSearchParams();
    params.set("limit", "50");
    if (query.trim()) params.set("q", query.trim());
    // Un enlace directo abre la ficha aunque ya haya cambiado de módulo.
    if (openContactId) params.set("contactId", openContactId);
    else params.set("estado", estado);
    if (append && nextCursorRef.current) params.set("cursor", nextCursorRef.current);
    if (append) setLoadingMore(true);
    else setListLoading(true);
    try {
      const res = await fetch(`/api/contacts?${params}`, { signal: controller.signal });
      if (!res.ok) throw new Error("No se pudo cargar la cartera");
      const data = (await res.json()) as { contacts: ContactDto[]; nextCursor?: string | null };
      if (controller.signal.aborted) return;
      setContacts((current) => {
        const combined = append ? [...current, ...data.contacts] : data.contacts;
        return combined.sort(
          (a, b) => priorityRank(a.priority ?? null) - priorityRank(b.priority ?? null)
        );
      });
      nextCursorRef.current = data.nextCursor ?? null;
      setNextCursor(nextCursorRef.current);
      setListFailed(false);
    } catch {
      if (!controller.signal.aborted) setListFailed(true);
    } finally {
      if (!controller.signal.aborted) {
        setListLoading(false);
        setLoadingMore(false);
        if (activeListRequest.current === controller) activeListRequest.current = null;
      }
    }
  }, [query, openContactId, estado]);

  useEffect(() => {
    activeListRequest.current?.abort();
    nextCursorRef.current = null;
    setNextCursor(null);
    setContacts([]);
    setListFailed(false);
    setListLoading(true);
    void refetch();
    return () => activeListRequest.current?.abort();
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

  async function convertToCustomer(contact: ContactDto): Promise<boolean> {
    if (converting) return false;
    setConverting(contact.id);
    setConvertError("");
    setConverted(null);
    const response = await fetch(`/api/contacts/${contact.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ estado: "cliente" }),
    }).catch(() => null);
    setConverting(null);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setConvertError(data?.error?.message ?? `No se pudo convertir a ${contact.name}. Revisa tu conexión e intenta de nuevo.`);
    } else {
      setConverted({ id: contact.id, name: contact.name });
    }
    // Sin respuesta no cambió nada: la lista se queda como está.
    if (response) void refetch();
    return Boolean(response?.ok);
  }

  async function deleteContact(id: string, name: string) {
    if (!(await confirmAction({ title: `¿Quitar a «${name}» de ${copy.title}?`, description: "Su conversación y mensajes seguirán disponibles en la Bandeja.", confirmLabel: "Quitar", tone: "danger" }))) return;
    const response = await fetch(`/api/contacts/${id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      await showProblem(`No se pudo quitar el ${copy.singular} de la lista`, "Revisa tu conexión e intenta de nuevo.");
      return;
    }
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
        module={copy.module}
        title={copy.title}
        actions={
          <>
            <Button size="sm" onClick={() => setCreando(true)}>
              <UserPlus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Nuevo {copy.singular}
            </Button>
            {isAdmin && (
              <>
                <Button size="sm" variant="outline" title="Importar" onClick={() => setImportando(true)}>
                  <Upload className="h-4 w-4" strokeWidth={1.8} />
                  <span className="max-sm:sr-only">Importar</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  title="Exportar"
                  onClick={() => {
                    const params = new URLSearchParams();
                    if (query.trim()) params.set("q", query.trim());
                    params.set("estado", estado);
                    window.open(`/api/contacts/export?${params}`, "_blank");
                  }}
                >
                  <Download className="h-4 w-4" strokeWidth={1.8} />
                  <span className="max-sm:sr-only">Exportar</span>
                </Button>
              </>
            )}
          </>
        }
      >
        <ModuleSearch
          className="mt-3"
          value={query}
          onChange={setQuery}
          placeholder={copy.search}
          resultCount={contacts.length}
        />
      </PageHeader>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {converted && (
          <p role="status" className="form-status--info mb-4 rounded-xl border px-4 py-3 text-sm">
            {converted.name} ya está en Clientes, con su historial y sus notas.{" "}
            <Link href={`/contacts?contact=${converted.id}`} className="font-medium underline">Ver ficha</Link>
          </p>
        )}
        {convertError && (
          <p role="alert" className="form-status--danger mb-4 rounded-xl border px-4 py-3 text-sm">{convertError}</p>
        )}
        {listLoading ? (
          <div aria-busy="true" aria-label={`Cargando ${copy.plural}`}>
            <span className="sr-only">Cargando {copy.plural}</span>
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }, (_, index) => (
                <li key={`contact-skeleton-${index}`} className="min-h-[330px] rounded-xl border bg-card p-5">
                  <div className="flex flex-col items-center gap-3">
                    <Skeleton className="h-14 w-14 rounded-full" />
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                  <div className="mt-8 space-y-3 border-t pt-4">
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-4/5" />
                    <Skeleton className="h-8 w-full" />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : listFailed && contacts.length === 0 ? (
          <LoadError
            message="No se pudo leer la cartera."
            detail={`«Aún no hay ${copy.plural}» sería otra cosa: la lista no llegó. Reintenta y, si sigue, avisa.`}
            onRetry={() => void refetch()}
          />
        ) : contacts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            {query.trim() ? (
              <>
                <p className="text-sm font-medium">Sin resultados</p>
                <p className="max-w-sm text-xs text-muted-foreground">
                  Nadie coincide con «{query.trim()}» entre los {copy.plural}.
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium">Aún no hay {copy.plural}</p>
                <p className="max-w-sm text-xs text-muted-foreground">
                  {copy.empty}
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
                  role="button"
                  tabIndex={0}
                  aria-label={`Ver ficha de ${c.name}`}
                  onClick={() => setViewing(c)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setViewing(c);
                    }
                  }}
                  className="group relative flex h-full min-h-[330px] cursor-pointer flex-col rounded-xl border bg-card p-5 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                        {c.estado === "cliente" && <button
                          type="button"
                          onClick={() => { setMenuOpen(null); void patch(c.id, { estado: "prospecto" }); }}
                          className="w-full px-3 py-1.5 text-left text-sm hover:bg-accent"
                        >
                          Regresar a Prospectos
                        </button>}
                        <button
                          type="button"
                          onClick={() => { setMenuOpen(null); void patch(c.id, { archived: !c.archivedAt }); }}
                          className="w-full px-3 py-1.5 text-left text-sm hover:bg-accent"
                        >
                          {c.archivedAt ? "Desarchivar" : "Archivar"}
                        </button>
                        {isAdmin && <button
                          type="button"
                          onClick={() => { setMenuOpen(null); void deleteContact(c.id, c.name); }}
                          className="w-full px-3 py-1.5 text-left text-sm text-destructive hover:bg-accent"
                        >
                          Quitar de {copy.title}
                        </button>}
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
                    {(c.priority || c.isDraft || c.archivedAt) && (
                      <div className="flex flex-wrap justify-center gap-1">
                        {c.priority && <PriorityBadge value={c.priority} />}
                        {c.isDraft && <Badge variant="warning" className="text-[10px]">Borrador</Badge>}
                        {c.archivedAt && <Badge variant="secondary" className="text-[10px]">Archivado</Badge>}
                      </div>
                    )}
                  </div>

                  {/* Datos de contacto */}
                  <div className="min-h-[76px] space-y-1.5 border-t py-3 text-xs text-muted-foreground">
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
                    {c.estado === "prospecto" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="mb-3 !mt-3 w-full"
                        data-convert-contact
                        disabled={converting !== null}
                        onKeyDown={(event) => event.stopPropagation()}
                        onClick={(event) => { event.stopPropagation(); void convertToCustomer(c); }}
                      >
                        <UserCheck className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
                        {converting === c.id ? "Convirtiendo…" : "Convertir a cliente"}
                      </Button>
                    )}
                  </div>

                  {/* Pie: un color por TIPO de dato; dos columnas iguales. */}
                  <ContactTags
                    channel={channelLabel}
                    origin={med}
                    content={c.source?.source === "capturada" ? SOURCE_LABELS[c.source.value] : null}
                    pipeline={contactTypeLabels[c.tipo ?? "prospecto"]}
                    estado={c.estado ?? "prospecto"}
                    assignee={c.assignedUserName ?? null}
                  />
                  {/* Atajos con ratón; en pantalla táctil están en «···». */}
                  <div className="absolute left-2 top-2 hidden gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:flex" onClick={(event) => event.stopPropagation()}>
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
                </li>
              );
            })}
          </ul>
        )}
        {!listLoading && listFailed && contacts.length > 0 && (
          <p role="alert" className="py-3 text-center text-sm text-destructive">
            No se pudo actualizar la lista. Puedes volver a intentar cargar más {copy.plural}.
          </p>
        )}
        {!listLoading && nextCursor && (
          <div className="flex justify-center py-5">
            <Button
              type="button"
              variant="outline"
              disabled={loadingMore}
              onClick={() => void refetch(true)}
            >
              {loadingMore ? `Cargando más ${copy.plural}…` : `Cargar más ${copy.plural}`}
            </Button>
          </div>
        )}
      </div>

      {editing && (
        <EditDialog
          contact={editing}
          isAdmin={isAdmin}
          contactTypeLabels={contactTypeLabels}
          onClose={() => setEditing(null)}
          onSave={async (patchBody) => {
            if (!await patch(editing.id, patchBody)) throw new Error(`No se pudo guardar el ${copy.singular}.`);
            setEditing(null);
          }}
        />
      )}

      {viewing && (
        <ContactDetailDialog
          contact={viewing}
          contactTypeLabels={contactTypeLabels}
          onClose={() => setViewing(null)}
          onNoteAdded={() => void refetch()}
          converting={converting !== null}
          onConvert={(contact) => void convertToCustomer(contact).then(() => setViewing(null))}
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
          estado={estado}
          onClose={() => setImportando(false)}
          onImported={() => void refetch()}
        />
      )}

      {creando && (
        <NewContactDialog
          role={role}
          estado={estado}
          contactTypeLabels={contactTypeLabels}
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
  attachments?: { id: string; url: string; mimeType: string }[];
};

function noteSourceLabel(source: string): string {
  if (source === "ai" || source === "bot") return "IA";
  if (source === "sistema") return "Sistema";
  if (source === "legacy") return "Anterior";
  if (source === "web") return "Sitio web";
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
  contactTypeLabels,
  onClose,
  onNoteAdded,
  converting,
  onConvert,
  onEdit,
  onSchedule,
}: {
  contact: ContactDto;
  contactTypeLabels: ContactTypeLabels;
  onClose: () => void;
  onNoteAdded: () => void;
  converting: boolean;
  onConvert: (contact: ContactDto) => void;
  onEdit: (contact: ContactDto) => void;
  onSchedule: (contact: ContactDto) => void;
}) {
  const [detail, setDetail] = useState<ContactDetailResponse | null>(null);
  const [noteHistory, setNoteHistory] = useState<ContactNoteEntry[]>([]);
  const [notesLoading, setNotesLoading] = useState(true);
  const [newNote, setNewNote] = useState("");
  const [noteImages, setNoteImages] = useState<File[]>([]);
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState("");
  const [error, setError] = useState("");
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
    let active = true;
    fetch(`/api/contacts/${initial.id}/notes`)
      .then((res) => res.ok ? res.json() as Promise<{ notes: ContactNoteEntry[] }> : null)
      .then((data) => { if (active && data) setNoteHistory(data.notes ?? []); })
      .catch(() => undefined)
      .finally(() => { if (active) setNotesLoading(false); });
    return () => { active = false; };
  }, [initial.id]);

  const contact = detail?.contact ?? initial;
  const noteImagePreviews = useMemo(() => noteImages.map((file) => URL.createObjectURL(file)), [noteImages]);
  useEffect(() => () => noteImagePreviews.forEach((url) => URL.revokeObjectURL(url)), [noteImagePreviews]);

  async function agregarNota() {
    const body = newNote.trim();
    if ((!body && noteImages.length === 0) || noteSaving) return;
    setNoteSaving(true);
    setNoteError("");
    const form = new FormData();
    form.set("body", body);
    for (const file of noteImages) form.append("images", file);
    const response = await fetch(`/api/contacts/${contact.id}/notes`, {
      method: "POST",
      body: form,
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
    setNoteImages([]);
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
  const channelTone: InsightTone = /whatsapp/i.test(channelLabel ?? "")
    ? "positive"
    : /instagram|messenger|facebook/i.test(channelLabel ?? "")
      ? "attention"
      : /web|chat/i.test(channelLabel ?? "")
        ? "positive"
        : "neutral";
  const mediumTone: InsightTone = /recomend|refer/i.test(medium ?? "")
    ? "positive"
    : /web|digital|red/i.test(medium ?? "")
      ? "neutral"
      : "attention";

  return (
    <InspectorPanel open onClose={onClose} title={`Ficha de ${contact.name}`}>
      <section className="flex min-h-0 flex-1 flex-col" aria-label={`Ficha de ${contact.name}`}>
        <header className="form-dialog-header">
          <div className="flex min-w-0 items-center gap-3">
            <ContactAvatar name={contact.name} seed={contact.id} size="lg" />
            <div className="min-w-0">
              <h2 className="form-dialog-title truncate">{contact.name}</h2>
              <p className="text-sm text-muted-foreground">Ficha del {contact.estado === "cliente" ? "cliente" : "prospecto"}</p>
            </div>
          </div>
          <button type="button" aria-label="Cerrar ficha" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
        {!detail && !error && <p className="mb-3 text-sm text-muted-foreground">Cargando datos completos…</p>}

        <section className="form-dialog-section">
        <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
          <DetailField label="Teléfono" value={contact.phone ? formatPhone(contact.phone) : null} tone="positive" />
          <DetailField label="Correo" value={email} tone="neutral" />
          <DetailField label="Etapa" value={stageName || null} tone={stageTone} />
          <DetailField label="Canal" value={channelLabel} tone={channelTone} />
          <DetailField label="Medio de contacto" value={medium} tone={mediumTone} />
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
          <DetailField label="Estado" value={contact.archivedAt ? "Archivado" : contact.estado === "cliente" ? `Cliente · ${contact.customerStatus ?? "activo"}` : "Prospecto"} tone={statusTone} />
          <DetailField label="Tipo de contacto" value={contactTypeLabels[contact.tipo ?? "prospecto"]} />
          <DetailField label="Responsable" value={contact.assignedUserName ?? "Sin asignar"} />
        </dl>
        </section>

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
            <label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-xs font-medium hover:bg-accent">
              Adjuntar imágenes
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                className="sr-only"
                onChange={(event) => {
                  const selected = Array.from(event.target.files ?? []);
                  setNoteImages((current) => [...current, ...selected].slice(0, 5));
                  event.currentTarget.value = "";
                }}
              />
            </label>
            {noteImages.length > 0 && <div className="flex flex-wrap gap-2">
              {noteImages.map((file, index) => <div key={`${file.name}-${file.lastModified}-${index}`} className="relative">
                {/* Preview remains local until the authenticated note upload succeeds. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={noteImagePreviews[index]} alt={`Vista previa de ${file.name}`} className="h-20 w-20 rounded-md border object-cover" />
                <button type="button" aria-label={`Quitar ${file.name}`} className="absolute -right-1 -top-1 rounded-full bg-card px-1.5 text-xs shadow" onClick={() => setNoteImages((current) => current.filter((_, i) => i !== index))}>×</button>
              </div>)}
            </div>}
            <div className="flex justify-end">
              <Button type="button" size="sm" disabled={(!newNote.trim() && noteImages.length === 0) || noteSaving} onClick={() => void agregarNota()}>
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
                  {note.attachments && note.attachments.length > 0 && <div className="mt-2 flex flex-wrap gap-2">
                    {note.attachments.map((attachment) => <a key={attachment.id} href={attachment.url} target="_blank" rel="noreferrer" aria-label="Abrir evidencia adjunta">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={attachment.url} alt="Evidencia adjunta a la nota" className="h-24 w-24 rounded-md border object-cover" loading="lazy" />
                    </a>)}
                  </div>}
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

        <footer className="flex shrink-0 flex-wrap gap-2 border-t px-5 py-4">
          <Button variant="outline" onClick={() => onSchedule(contact)}>
            <CalendarClock className="mr-2 h-4 w-4" />Programar mensaje
          </Button>
          <Link href={`/inbox?contact=${contact.id}`}>
            <Button variant="outline"><MessageSquareText className="mr-2 h-4 w-4" />Abrir conversación</Button>
          </Link>
          <Button variant={contact.estado === "cliente" ? "default" : "outline"} onClick={() => onEdit(contact)}>
            Editar {contact.estado === "cliente" ? "cliente" : "prospecto"}
          </Button>
          {contact.estado === "prospecto" && (
            <Button disabled={converting} data-convert-contact onClick={() => onConvert(contact)}>
              <UserCheck className="mr-2 h-4 w-4" />{converting ? "Convirtiendo…" : "Convertir a cliente"}
            </Button>
          )}
        </footer>
      </section>
    </InspectorPanel>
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

const BUSINESS_CONTRACT_FIELDS = new Set(
  SECCIONES_CONTRATO.flatMap((section) => section.campos).filter((field) => field.origen === "negocio").map((field) => field.clave)
);

function EditDialog({
  contact,
  isAdmin,
  contactTypeLabels,
  onClose,
  onSave,
}: {
  contact: ContactDto;
  isAdmin: boolean;
  contactTypeLabels: ContactTypeLabels;
  onClose: () => void;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const [name, setName] = useState(contact.name);
  const [tipo, setTipo] = useState<ContactType>(contact.tipo ?? "prospecto");
  const [priority, setPriority] = useState(contact.priority ?? "");
  const [stageId, setStageId] = useState("");
  const [stages, setStages] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [amount, setAmount] = useState(contact.amountCents == null ? "" : (contact.amountCents / 100).toFixed(2));
  const [customerStatus, setCustomerStatus] = useState<"activo" | "pausado" | "cerrado" | "perdido">(contact.customerStatus ?? "activo");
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
  const [contractData, setContractData] = useState<ContractData>(contact.contractData ?? {});
  // El mismo criterio que usa Contratos; lo del negocio se captura en Ajustes.
  const contractMissing = camposPendientes(contractFieldsFromContact({
    name, phone, notes: contact.notes, rfc, address, birthDate, birthPlace, occupation, maritalStatus, contractData,
  })).filter(({ clave }) => !BUSINESS_CONTRACT_FIELDS.has(clave)).map(({ etiqueta }) => etiqueta);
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

  useEffect(() => {
    let active = true;
    const pipeline = CONTACT_TYPE_PIPELINES[tipo];
    fetch(`/api/pipeline/stages?pipeline=${pipeline}`)
      .then((response) => response.ok ? response.json() as Promise<{ stages?: { id: string; name: string; kind: string }[] }> : null)
      .then((data) => {
        if (!active || !Array.isArray(data?.stages)) return;
        setStages(data.stages);
        setStageId(data.stages.find((stage) => stage.name === contact.stageName)?.id ?? "");
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [contact.stageName, tipo]);

  async function guardar(borrador = false) {
    if (!listo && !borrador) return;
    setSaving(true);
    setSaveError("");
    const patch: Record<string, unknown> = {
      name: borrador ? name.trim() || `Borrador ${new Date().toLocaleDateString("es-MX")}` : name.trim(),
      priority: priority || null,
      isDraft: borrador,
    };
    if (tipo !== (contact.tipo ?? "prospecto")) patch.tipo = tipo;
    if (stageId) patch.stageId = stageId;
    const amountCents = amount.trim() ? parseMoneyToCents(amount) : null;
    if (amount.trim() && amountCents === null) {
      setSaveError("Captura un monto válido.");
      setSaving(false);
      return;
    }
    if (amountCents !== contact.amountCents) patch.amountCents = amountCents;
    if (contact.estado === "cliente") patch.customerStatus = customerStatus;
    if (phone !== (contact.phone ?? "")) patch.phone = phone || null;
    patch.rfc = rfc.trim() || null;
    patch.address = address.trim() || null;
    patch.birthDate = birthDate.trim() || null;
    patch.birthPlace = birthPlace.trim() || null;
    patch.occupation = occupation.trim() || null;
    patch.maritalStatus = maritalStatus.trim() || null;
    patch.contractData = cleanContractData(contractData);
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
      className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        className="form-dialog-shell my-auto max-w-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="form-dialog-header">
          <div>
            <h3 className="form-dialog-title">Editar contacto</h3>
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
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="521XXXXXXXXXX"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-tipo">
              Tipo de contacto
            </label>
            <ChoiceField
              id="edit-tipo"
              data-contact-tipo
              label="Tipo de contacto"
              value={tipo}
              onChange={(next) => setTipo(next as ContactType)}
              options={contactTypeOptions(contactTypeLabels)}
              className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
            />
            <p className="text-xs text-muted-foreground">
              Al guardar, su oportunidad se coloca en el pipeline asociado a «{contactTypeLabels[tipo]}».
            </p>
          </div>
          {contact.estado === "cliente" && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="edit-customer-status">Estado del cliente</label>
              <ChoiceField
                id="edit-customer-status"
                label="Estado del cliente"
                value={customerStatus}
                onChange={(next) => setCustomerStatus(next as typeof customerStatus)}
                options={[
                  { value: "activo", label: "Activo" },
                  { value: "pausado", label: "Pausado" },
                  { value: "cerrado", label: "Cerrado" },
                  { value: "perdido", label: "Perdido" },
                ]}
                className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
              />
            </div>
          )}
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-priority">Prioridad</label>
            <ChoiceField
              id="edit-priority"
              label="Prioridad"
              value={priority}
              onChange={(next) => setPriority(next)}
              options={[
                { value: "", label: "Sin prioridad" },
                { value: "alta", label: "Alta" },
                { value: "media", label: "Media" },
                { value: "baja", label: "Baja" },
              ]}
              className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-stage">Etapa comercial</label>
            <select id="edit-stage" value={stageId} onChange={(event) => setStageId(event.target.value)} className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm">
              <option value="">Conservar etapa actual</option>
              {stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-amount">Monto de oportunidad</label>
            <NumberInput id="edit-amount" value={amount} onValueChange={setAmount} placeholder="Sin monto" />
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
          <p className="text-xs text-muted-foreground">Al seleccionar a este contacto en Contratos, el documento se llena con estos datos.</p>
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
          <ContractDataFields value={contractData} onChange={setContractData} missing={contractMissing} />
        </div>
        <div className={tab === "seguimiento" ? "space-y-3" : "hidden"}>
          {isAdmin && <MemberPicker
            value={assignedUserId}
            onChange={setAssignedUserId}
            label="Responsable del cliente"
            emptyLabel="Sin asignar"
          />}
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
                  <NumberInput
                    id="edit-purchase-amount"
                    value={purchaseAmount}
                    onValueChange={setPurchaseAmount}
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
