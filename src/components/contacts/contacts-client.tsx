"use client";

import { lighterImage } from "@/lib/product-images";
import { recall, remember } from "@/lib/remembered";
import {
  Users,
  CalendarClock,
  Check,
  Download,
  MessageSquareText,
  MoreHorizontal,
  Upload,
  UserCheck,
  X,
  NotebookPen,
} from "lucide-react";
import { RecordSection } from "@/components/ui/record-sheet";
import { EmptyState } from "@/components/ui/empty-state";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ContactDto } from "@/lib/types";
import { CONTACT_TYPE_PIPELINES, contactTypeOptions, type ContactType, type ContactTypeLabels } from "@/lib/contact-type-labels";
import { formatPhone } from "@/lib/utils";
import { type InsightTone } from "@/lib/chart-colors";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ContactAvatar } from "@/components/avatar";
import { MemberPicker } from "@/components/member-picker";
import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { ChoiceField } from "@/components/ui/choice-field";
import { patchRecord } from "@/components/ui/inline-field";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { mediumLabel, normalizeMedium } from "@/lib/contact-medium";
import { SOURCE_LABELS, SOURCE_VALUES } from "@/server/contact-source";
import { cleanContractData, contractFieldsFromContact, type ContractData } from "@/lib/contract-client-data";
import { camposPendientes, SECCIONES_CONTRATO } from "@/server/contratos/plantilla-corretaje";
import { ClosingsCard } from "@/components/closings/closings-card";
import { JourneyCard } from "./journey-card";
import { HealthCard } from "@/components/health/health-factors";
import { ContactRecordFields } from "./contact-record-fields";
import { ContractDataFields } from "./contract-data-fields";
import { MediumPicker } from "./medium-picker";
import { priorityRank } from "@/server/leads/priority";
import { PriorityBadge } from "@/components/pipeline/priority-picker";
import { NewContactDialog } from "./new-contact-dialog";
import { ImportContactsDialog } from "./import-contacts-dialog";
import { InspectorPanel } from "@/components/inspector-panel";
import { SwipeHint } from "@/components/swipe-hint";
import { useSwipeRows } from "@/lib/use-swipe-rows";
import { ScheduleMessageDialog } from "./schedule-message-dialog";
import { PageHeader } from "@/components/page-header";
import { ModuleSearch } from "@/components/module-search";
import { useOpenParam } from "@/lib/use-open-param";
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

export function ContactsClient({ role, estado, health = false }: { role: string; estado: Estado; health?: boolean }) {
  const copy = MODULES[estado];
  const isAdmin = canManageTeam(role);
  const contactTypeLabels = useContactTypeLabels();
  const router = useRouter();
  const [contacts, setContacts] = useState<ContactDto[]>(() => recall<ContactDto[]>(`cartera:${estado}`) ?? []);
  const [listFailed, setListFailed] = useState(false);
  const [listLoading, setListLoading] = useState(contacts.length === 0);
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
  useOpenParam("agregar", () => setCreando(true));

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
    // La primera página sin búsqueda es la que se enseña al regresar.
    const memory = query.trim() || openContactId || append ? "" : `cartera:${estado}`;
    if (append) setLoadingMore(true);
    else if (!memory || !recall(memory)) setListLoading(true);
    try {
      const res = await fetch(`/api/contacts?${params}`, { signal: controller.signal });
      if (!res.ok) throw new Error("No se pudo cargar la cartera");
      const data = (await res.json()) as { contacts: ContactDto[]; nextCursor?: string | null };
      if (controller.signal.aborted) return;
      if (memory) remember(memory, [...data.contacts].sort((a, b) => priorityRank(a.priority ?? null) - priorityRank(b.priority ?? null)));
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
    // Con lo de la última visita a la vista no hace falta vaciar la lista.
    const last = query.trim() || openContactId ? undefined : recall<ContactDto[]>(`cartera:${estado}`);
    setContacts(last ?? []);
    setListFailed(false);
    setListLoading(!last);
    void refetch();
    return () => activeListRequest.current?.abort();
  }, [refetch, query, openContactId, estado]);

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

  // ── Elegir varios ──
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [removing, setRemoving] = useState(false);
  useEffect(() => { setPicked((current) => (current ? new Set() : current)); }, [query]);
  const toggle = (id: string) => setPicked((current) => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });

  /** Todos los que cumplen la búsqueda, también los que aún no se han cargado. */
  async function pickAll() {
    setRemoving(true);
    const ids = new Set<string>();
    let cursor: string | null = null;
    do {
      const params: URLSearchParams = new URLSearchParams({ limit: "200", estado, ...(query.trim() ? { q: query.trim() } : {}), ...(cursor ? { cursor } : {}) });
      const res: Response | null = await fetch(`/api/contacts?${params}`).catch(() => null);
      const data: { contacts: { id: string }[]; nextCursor?: string | null } | null = res?.ok ? await res.json() : null;
      if (!data) { setRemoving(false); await showProblem("No se pudieron elegir todos", "Revisa tu conexión e intenta de nuevo."); return; }
      data.contacts.forEach((contact) => ids.add(contact.id));
      cursor = data.nextCursor ?? null;
    } while (cursor);
    setPicked(ids);
    setRemoving(false);
  }

  async function removePicked() {
    const ids = [...(picked ?? [])];
    const many = ids.length === 1 ? `1 ${copy.singular}` : `${ids.length.toLocaleString("es-MX")} ${copy.plural}`;
    if (!ids.length || !(await confirmAction({ title: `¿Eliminar ${many}?`, description: "Salen de la lista y de las cifras. Sus conversaciones siguen en la Bandeja, y si vuelven a escribir, regresan.", confirmLabel: `Eliminar ${many}`, tone: "danger" }))) return;
    setRemoving(true);
    let failed = false;
    for (let offset = 0; offset < ids.length && !failed; offset += 200) {
      const batch = ids.slice(offset, offset + 200);
      const res = await fetch("/api/contacts", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: batch }) }).catch(() => null);
      if (res?.ok) setPicked((current) => new Set([...(current ?? [])].filter((id) => !batch.includes(id))));
      else failed = true;
    }
    setRemoving(false);
    if (failed) await showProblem("No se pudieron eliminar todos", "Los que faltan siguen elegidos. Revisa tu conexión e intenta de nuevo.");
    else setPicked(null);
    void refetch();
  }

  const rowsRef = useRef<HTMLDivElement>(null);
  useSwipeRows(rowsRef, (id) => {
    if (picked) return;
    const contact = contacts.find((item) => item.id === id);
    if (contact) setViewing(contact);
  });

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
        phoneRow
        actions={
          <>
            {health && <Link href="/contacts/salud" className="inline-flex min-h-9 items-center rounded-lg border border-border-strong px-3 text-sm font-semibold hover:border-foreground max-md:hidden">Salud de clientes</Link>}
            <AddButton data-add-short className="max-md:order-last max-md:h-11 max-md:text-sm" onClick={() => setCreando(true)}>Agregar {copy.singular}</AddButton>
            {isAdmin && (
              <>
                <Button size="sm" variant="outline" title="Importar" className="max-md:h-11 max-md:w-10 max-md:px-0" onClick={() => setImportando(true)}>
                  <Upload className="h-4 w-4" strokeWidth={1.8} />
                  <span className="max-md:sr-only">Importar</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  title="Exportar"
                  className="max-md:h-11 max-md:w-10 max-md:px-0"
                  onClick={() => {
                    const params = new URLSearchParams();
                    if (query.trim()) params.set("q", query.trim());
                    params.set("estado", estado);
                    window.open(`/api/contacts/export?${params}`, "_blank");
                  }}
                >
                  <Download className="h-4 w-4" strokeWidth={1.8} />
                  <span className="max-md:sr-only">Exportar</span>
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
          plain
          aside={estado === "prospecto" && isAdmin && contacts.length > 0 ? (
            <button type="button" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4 md:min-h-9" onClick={() => setPicked(picked ? null : new Set())}>{picked ? "Cancelar" : "Seleccionar"}</button>
          ) : health ? <Link href="/contacts/salud" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4 md:hidden">Salud de clientes</Link> : null}
        />
      </PageHeader>

      <div ref={rowsRef} className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6">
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
            <ul className="divide-y rounded-2xl border bg-card">
              {Array.from({ length: 8 }, (_, index) => (
                <li key={`contact-skeleton-${index}`} className="flex min-h-[72px] items-center gap-3 px-4 py-3">
                  <Skeleton className="h-10 w-10 rounded-full" />
                  <div className="flex-1 space-y-2"><Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-56 max-w-full" /></div>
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
          query.trim() ? (
            <EmptyState icon={Users} title="Sin resultados" description={`Nadie coincide con «${query.trim()}» entre los ${copy.plural}.`} action={<Button size="sm" variant="outline" onClick={() => setQuery("")}>Quitar búsqueda</Button>} />
          ) : (
            <EmptyState icon={Users} title={`Aún no hay ${copy.plural}`} description={copy.empty} action={<AddButton onClick={() => setCreando(true)}>Agregar {copy.singular}</AddButton>} />
          )
        ) : (
          <ul data-contact-list className="divide-y rounded-2xl border bg-card shadow-xs">
            {contacts.map((c) => {
              const med = mediumLabel(c.medium, c.mediumDetail);
              const email = typeof c.ficha?.email === "string" ? c.ficha.email : null;
              const channelLabel = CHANNEL_LABEL[c.channel as Channel] ?? c.channel;
              const money = formatMoneyCents(c.amountCents, "MXN");
              const origin = c.source?.source === "capturada" ? SOURCE_LABELS[c.source.value] : null;
              return (
                <li key={c.id} data-swipe-open={c.id} className="group/row [touch-action:pan-y_pinch-zoom] group relative flex items-center gap-1 pr-2 first:rounded-t-2xl last:rounded-b-2xl hover:bg-bg-hover">
                  <SwipeHint />
                  <button
                    type="button"
                    aria-label={picked ? `Elegir a ${c.name}` : `Ver ficha de ${c.name}`}
                    aria-pressed={picked ? picked.has(c.id) : undefined}
                    onClick={() => (picked ? toggle(c.id) : setViewing(c))}
                    className="flex min-h-[72px] min-w-0 flex-1 items-center gap-3 py-3 pl-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:pl-4"
                  >
                    {picked ? (
                      <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 ${picked.has(c.id) ? "border-brand bg-brand text-brand-fg" : "border-border-strong bg-card"}`}>{picked.has(c.id) && <Check className="h-4 w-4" strokeWidth={3} />}</span>
                    ) : <ContactAvatar name={c.name} seed={c.id} />}
                    <span className="min-w-0 flex-1 lg:max-w-[340px]">
                      <span className="line-clamp-2 text-[15px] font-semibold leading-snug" title={c.name}>{c.name}</span>
                      <span className="block truncate text-[13px] text-text-2">{[c.phone ? formatPhone(c.phone) : null, email].filter(Boolean).join(" · ") || "Sin teléfono ni correo"}</span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        {c.stageName && <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${stageTone(c.stageName)}`}>{c.stageName}</span>}
                        {c.priority && <PriorityBadge value={c.priority} />}
                        {c.isDraft && <Badge variant="warning" className="text-[10px]">Borrador</Badge>}
                        {c.archivedAt && <Badge variant="secondary" className="text-[10px]">Archivado</Badge>}
                      </span>
                    </span>
                    <span className="hidden min-w-0 flex-1 text-[13px] text-text-2 lg:block">
                      <span className="block truncate">{[channelLabel, med].filter(Boolean).join(" · ")}</span>
                      <span className="block truncate">{[contactTypeLabels[c.tipo ?? "prospecto"], origin].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="max-w-[38%] shrink-0 text-right text-[13px] text-text-2 lg:w-44">
                      {money && <span className="block text-sm font-semibold tabular-nums text-foreground">{money}</span>}
                      <span className="block truncate lg:hidden">{channelLabel}</span>
                      <span className="block truncate">{c.assignedUserName ?? "Sin responsable"}</span>
                    </span>
                  </button>
                  {c.estado === "prospecto" && !picked && (
                    <Button type="button" size="sm" variant="outline" className="hidden lg:inline-flex" data-convert-contact disabled={converting !== null} onClick={() => void convertToCustomer(c)}>
                      <UserCheck className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
                      {converting === c.id ? "Convirtiendo…" : "Convertir a cliente"}
                    </Button>
                  )}
                  {!picked && <><Link href={`/inbox?contact=${c.id}`} aria-label="Abrir conversación" title="Abrir conversación" className="hidden h-11 w-11 shrink-0 place-items-center rounded-lg text-text-2 hover:bg-accent sm:grid">
                    <MessageSquareText className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden />
                  </Link>
                  <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      aria-label={`Acciones de ${c.name}`}
                      aria-expanded={menuOpen === c.id}
                      onClick={() => setMenuOpen(menuOpen === c.id ? null : c.id)}
                      className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground hover:bg-accent"
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden />
                    </button>
                    {menuOpen === c.id && (
                      <div className="absolute right-0 top-11 z-20 w-52 rounded-md border bg-card py-1 shadow-lg">
                        {c.estado === "prospecto" && <button
                          type="button"
                          disabled={converting !== null}
                          onClick={() => { setMenuOpen(null); void convertToCustomer(c); }}
                          className="w-full px-3 py-2.5 text-left text-sm hover:bg-accent lg:hidden"
                        >
                          Convertir a cliente
                        </button>}
                        <button
                          type="button"
                          onClick={() => { setMenuOpen(null); setEditing(c); }}
                          className="w-full px-3 py-2.5 text-left text-sm hover:bg-accent"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => { setMenuOpen(null); setScheduling(c); }}
                          className="w-full px-3 py-2.5 text-left text-sm hover:bg-accent"
                        >
                          Programar mensaje
                        </button>
                        <Link href={`/inbox?contact=${c.id}`} className="block px-3 py-2.5 text-sm hover:bg-accent">
                          Abrir conversación
                        </Link>
                        {c.estado === "cliente" && <button
                          type="button"
                          onClick={() => { setMenuOpen(null); void patch(c.id, { estado: "prospecto" }); }}
                          className="w-full px-3 py-2.5 text-left text-sm hover:bg-accent"
                        >
                          Regresar a Prospectos
                        </button>}
                        <button
                          type="button"
                          onClick={() => { setMenuOpen(null); void patch(c.id, { archived: !c.archivedAt }); }}
                          className="w-full px-3 py-2.5 text-left text-sm hover:bg-accent"
                        >
                          {c.archivedAt ? "Desarchivar" : "Archivar"}
                        </button>
                        {isAdmin && <button
                          type="button"
                          onClick={() => { setMenuOpen(null); void deleteContact(c.id, c.name); }}
                          className="w-full px-3 py-2.5 text-left text-sm text-destructive hover:bg-accent"
                        >
                          Quitar de {copy.title}
                        </button>}
                      </div>
                    )}
                  </div></>}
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
      {picked && (
        <div role="toolbar" aria-label="Elegidos" className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:px-6">
          <p role="status" className="min-w-0 flex-1 text-sm font-semibold tabular-nums">{picked.size === 0 ? "Toca a quien quieras elegir" : `${picked.size.toLocaleString("es-MX")} ${picked.size === 1 ? "elegido" : "elegidos"}`}</p>
          <Button variant="outline" className="h-11" disabled={removing} onClick={() => (picked.size > 0 && picked.size >= contacts.length && !nextCursor ? setPicked(new Set()) : void pickAll())}>{picked.size > 0 && picked.size >= contacts.length && !nextCursor ? "Ninguno" : "Todos"}</Button>
          <Button variant="destructive" className="h-11" disabled={removing || picked.size === 0} onClick={() => void removePicked()}>{removing ? "Espera…" : "Eliminar"}</Button>
        </div>
      )}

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
          isAdmin={isAdmin}
          onSaved={() => void refetch()}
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
  isAdmin,
  onSaved,
  onSchedule,
}: {
  contact: ContactDto;
  contactTypeLabels: ContactTypeLabels;
  onClose: () => void;
  onNoteAdded: () => void;
  converting: boolean;
  onConvert: (contact: ContactDto) => void;
  isAdmin: boolean;
  onSaved: () => void;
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
  const loadDetail = useCallback(async () => {
    const res = await fetch(`/api/contacts/${initial.id}`, { cache: "no-store" });
    if (!res.ok) throw new Error("No se pudo cargar la ficha del contacto.");
    return await res.json() as ContactDetailResponse;
  }, [initial.id]);
  /** Guarda un solo dato y vuelve a leer la ficha: cambiar el tipo también mueve la etapa. */
  async function save(patch: Record<string, unknown>) {
    await patchRecord(`/api/contacts/${initial.id}`, patch);
    onSaved();
    await loadDetail().then(setDetail, () => setError("Se guardó, pero no se pudo actualizar la ficha. Ciérrala y vuelve a abrirla."));
  }
  useEffect(() => {
    let active = true;
    loadDetail()
      .then((data) => { if (active) setDetail(data); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "Error de conexión."); });
    return () => { active = false; };
  }, [loadDetail]);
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
  const medium = mediumLabel(contact.medium, contact.mediumDetail);
  const channelLabel = CHANNEL_LABEL[contact.channel as Channel] ?? contact.channel;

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
    <InspectorPanel open onClose={onClose} title={`Ficha de ${contact.name}`} swipeToClose={!newNote.trim() && noteImages.length === 0}>
      <section className="flex min-h-0 flex-1 flex-col" aria-label={`Ficha de ${contact.name}`}>
        <header className="form-dialog-header">
          <div className="min-w-0">
            <h2 className="form-dialog-title truncate">{contact.name}</h2>
            <p className="text-sm text-muted-foreground max-md:text-xs">Ficha del {contact.estado === "cliente" ? "cliente" : "prospecto"}</p>
          </div>
          <button type="button" aria-label="Cerrar ficha" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
        {!detail && !error && <p className="mb-3 text-sm text-muted-foreground">Cargando datos completos…</p>}

        {contact.isDraft && (
          <p className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
            Es un borrador: todavía no tiene oportunidad.
            <Button size="sm" variant="outline" onClick={() => void save({ isDraft: false }).catch((cause: Error) => setError(cause.message))}>Terminar borrador</Button>
          </p>
        )}
        <ContactRecordFields
          contact={contact}
          stage={detail?.stage ?? null}
          tones={{ stage: stageTone, channel: channelTone, medium: mediumTone, source: sourceTone, priority: priorityTone, status: statusTone }}
          isAdmin={isAdmin}
          contactTypeLabels={contactTypeLabels}
          save={save}
        />

        <HealthCard contactId={contact.id} />
        <ClosingsCard contactId={contact.id} name={contact.name} advisorUserId={contact.assignedUserId ?? null} closedAt={contact.closedAt ?? null} onUnmark={() => save({ closed: false })} onChanged={() => void loadDetail().then(setDetail).catch(() => undefined)} />
        <JourneyCard contactId={contact.id} />
        <RecordSection icon={NotebookPen} title="Historial de notas" className="mt-4 space-y-3" data-contact-note-history>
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
                      <img src={lighterImage(attachment.url, "thumb")} alt="Evidencia adjunta a la nota" className="h-24 w-24 rounded-md border object-cover" loading="lazy" />
                    </a>)}
                  </div>}
                </li>
              ))}
            </ol>
          )}
        </RecordSection>
        </div>

        <footer className="panel-actions flex shrink-0 flex-wrap gap-2 border-t px-5 py-4">
          <Button variant="outline" onClick={() => onSchedule(contact)}>
            <CalendarClock className="mr-2 h-4 w-4 max-md:hidden" />Programar<span className="max-md:sr-only">&nbsp;mensaje</span>
          </Button>
          <Link href={`/inbox?contact=${contact.id}`}>
            <Button variant="outline"><MessageSquareText className="mr-2 h-4 w-4 max-md:hidden" /><span className="md:hidden">Escribir</span><span className="max-md:hidden">Abrir conversación</span></Button>
          </Link>
          {contact.estado === "prospecto" && (
            <Button disabled={converting} data-convert-contact onClick={() => onConvert(contact)}>
              <UserCheck className="mr-2 h-4 w-4 max-md:hidden" />{converting ? "Convirtiendo…" : "Convertir a cliente"}
            </Button>
          )}
        </footer>
      </section>
    </InspectorPanel>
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
    ...(contact.estado === "cliente" ? [{ id: "contrato" as const, label: "Datos del contrato" }] : []),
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
            <p className="mt-1 text-sm text-muted-foreground">{contact.name} · Paso {tabs.findIndex((item) => item.id === tab) + 1} de {tabs.length}: {tabs.find((item) => item.id === tab)!.label}</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div key={tab} className="form-dialog-scroll space-y-4">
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
