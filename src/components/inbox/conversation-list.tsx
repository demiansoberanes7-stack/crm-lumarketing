"use client";

import { PhoneOptions } from "@/components/phone-options";
import { useEffect, useRef, useState } from "react";
import { Search, UserRound, X, Mail } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ConversationCountsDto, ConversationDto } from "@/lib/types";
import { isWithinLoaded, type InboxFilters } from "@/lib/inbox-page";
import type { CrmMember } from "@/components/member-picker";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ChannelBadge } from "@/components/channel-badge";
import { matchesQuery } from "@/lib/search";
import { cn } from "@/lib/utils";
import { useTapAway } from "@/lib/use-tap-away";
import { ContactAvatar } from "@/components/avatar";
import { LoadError } from "@/components/load-error";
import { formatTime, previewText } from "./helpers";

/* Puntos de etapa con la paleta de la landing: azul, ámbar, verde WhatsApp. */
const STAGE_DOT: Record<string, string> = {
  Nuevo: "#8391aa",
  "En conversación": "#0d5bff",
  Interesado: "#f2a71b",
  Cliente: "#1fb35b",
  Perdido: "#d94a4a",
};
const STAGE_DOT_FALLBACK = "#8391aa";

function EmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="font-serif text-[21px] italic leading-tight text-foreground">
        Sin conversaciones todavía
      </p>
      <p className="text-xs text-text-3">
        Cuando alguien escriba por cualquiera de tus canales conectados, la
        conversación aparecerá aquí en tiempo real.
      </p>
    </div>
  );
}

export function ConversationList({
  conversations: conversationsProp,
  counts,
  cursor,
  pageLoading,
  moreFailed,
  onLoadMore,
  onFiltersChange,
  loadFailed = false,
  loadFailureDetail = "",
  onRetry,
  channels,
  enabledChannels,
  showEmail,
  selectedId,
  onSelect,
}: {
  /** Chats ya cargados; el resto llega por páginas al bajar. */
  conversations: ConversationDto[] | null;
  /** Conteos de toda la Bandeja; null mientras no se conocen. */
  counts: ConversationCountsDto | null;
  /** Hasta dónde llega lo cargado; null = no hay más. */
  cursor: string | null;
  pageLoading: boolean;
  moreFailed: boolean;
  onLoadMore: () => void;
  onFiltersChange: (filters: InboxFilters) => void;
  /** La última lectura de la lista falló: no es lo mismo que «no hay chats». */
  loadFailed?: boolean;
  loadFailureDetail?: string;
  onRetry?: () => void;
  /** Canales visibles para esta organización; los ocultos no llegan aquí. */
  channels: readonly Channel[];
  /** Canales encendidos en esta instancia (ADR-001). */
  enabledChannels: readonly Channel[];
  showEmail: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const searchParams = useSearchParams();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "waiting">(() =>
    searchParams.get("filter") === "waiting" ? "waiting" : "all"
  );
  const [stage, setStage] = useState<string>("all");
  const [advisor, setAdvisor] = useState("all");
  const [advisors, setAdvisors] = useState<CrmMember[]>([]);
  const channelParam = searchParams.get("channel");
  // Un enlace a un canal apagado no debe dejar la lista vacía sin explicación:
  // se abre en "Todas".
  const [inbox, setInbox] = useState<Channel | "all">(
    enabledChannels.includes(channelParam as Channel)
      ? (channelParam as Channel)
      : "all"
  );
  useTapAway(filter !== "all" || inbox !== "all" || stage !== "all" || advisor !== "all", () => { setFilter("all"); setInbox("all"); setStage("all"); setAdvisor("all"); });
  const inputRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  // Al teclear se espera un momento; cualquier otro filtro se aplica al instante.
  const [sentQuery, setSentQuery] = useState(query);
  useEffect(() => {
    if (query === sentQuery) return;
    const timer = setTimeout(() => setSentQuery(query), 250);
    return () => clearTimeout(timer);
  }, [query, sentQuery]);
  useEffect(() => {
    onFiltersChange({ q: sentQuery, filter, channel: inbox, stage, advisor });
  }, [onFiltersChange, sentQuery, filter, inbox, stage, advisor]);

  // El observador se rehace con cada página: si el final sigue a la vista
  // (pocos renglones o pantalla alta), pide la siguiente. También se rehace al
  // terminar una lectura: si la página que viajaba se descartó (reconexión,
  // cambio de filtro), el cursor no cambia y nadie más la volvería a pedir.
  useEffect(() => {
    const end = moreRef.current;
    if (!end || !cursor || moreFailed || pageLoading) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) onLoadMore(); },
      { root: end.parentElement, rootMargin: "400px" }
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [cursor, moreFailed, pageLoading, onLoadMore]);

  const [emailUnread, setEmailUnread] = useState(0);

  // Los asesores son los miembros del negocio, no nombres sueltos tecleados
  // en una ficha: cualquier cuenta creada puede filtrar y recibir seguimiento.
  useEffect(() => {
    let alive = true;
    fetch("/api/members")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (alive) setAdvisors(data?.members ?? []); })
      .catch(() => null);
    return () => { alive = false; };
  }, []);

  /**
   * Rescate de lo tecleado ANTES de que hidratara el JS. La caja se pinta en
   * el HTML del servidor, así que se puede escribir en ella mientras carga la
   * página; al montar, React la dejaba vacía y esas pulsaciones se perdían en
   * silencio (el usuario veía la lista entera "sin filtrar"). Por eso el input
   * es NO controlado: el DOM manda y aquí solo adoptamos su valor.
   */
  useEffect(() => {
    const typed = inputRef.current?.value ?? "";
    if (typed) setQuery(typed);
  }, []);

  /**
   * Distintivo de correos sin leer sobre el ícono Mail. Se consulta al montar
   * y cada minuto (el buzón sincroniza en segundo plano): no hay evento SSE de
   * email, así que el refresco es por sondeo. Si la llamada falla (sin sesión,
   * red caída) el contador simplemente no aparece — jamás tumba la bandeja.
   */
  useEffect(() => {
    let alive = true;
    async function load() {
      const res = await fetch("/api/email/stats").catch(() => null);
      if (!alive || !res?.ok) return;
      const data = (await res.json().catch(() => null)) as { unread?: number } | null;
      if (data && typeof data.unread === "number") setEmailUnread(data.unread);
    }
    if (!showEmail) return;
    void load();
    const id = setInterval(() => void load(), 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [showEmail]);

  const loading = conversationsProp === null;
  const conversations = conversationsProp ?? [];
  // Solo NOMBRE y TELÉFONO, como cualquier filtro de contactos. Antes también
  // miraba el preview, y como el agente nombra al dueño en sus propios
  // mensajes, buscar ese nombre devolvía media bandeja. Encima era una
  // búsqueda de mensajes a medias: solo el último de cada hilo, no el historial.
  const searched = conversations.filter(
    (c) =>
      matchesQuery(query, {
        text: [c.contact.name],
        phone: c.contact.phone,
      }) && (stage === "all" || c.stageName === stage)
      && (advisor === "all" || c.contact.assignedUserId === advisor)
  );
  // La bandeja elegida es el filtro de AFUERA: "Todas" y "No leídas" cuentan
  // dentro de ella, no sobre la suma de los dos canales.
  const inInbox =
    inbox === "all" ? searched : searched.filter((c) => c.channel === inbox);
  // Los conteos son de toda la Bandeja y los da el servidor. Sin ellos (sin
  // conexión, con la última lectura guardada) se cuenta lo que hay cargado.
  const countOf = (kind: "all" | "unread" | "waiting", fallback: number) =>
    counts
      ? channels
          .filter((ch) => inbox === "all" || ch === inbox)
          .reduce((sum, ch) => sum + (counts.channels[ch]?.[kind] ?? 0), 0)
      : fallback;
  const inboxCount = (ch: Channel) =>
    counts ? counts.channels[ch]?.all ?? 0 : searched.filter((c) => c.channel === ch).length;
  const allCount = countOf("all", inInbox.length);
  const unreadCount = countOf("unread", inInbox.filter((c) => c.unreadCount > 0).length);
  const waitingCount = countOf("waiting", inInbox.filter((c) => c.lastMessageDirection === "in").length);
  const total = Math.max(counts?.total ?? 0, conversations.length);
  const matching = filter === "unread"
    ? inInbox.filter((c) => c.unreadCount > 0)
    : filter === "waiting"
      ? inInbox.filter((c) => c.lastMessageDirection === "in")
      : inInbox;
  const visible = matching.filter((c) => isWithinLoaded(c, cursor));
  // Con un solo canal encendido no hay bandejas que distinguir: ni marca en
  // los renglones ni filtro. La pantalla queda exactamente como antes de 014.
  const multiChannel = channels.length > 1;

  // Etapas presentes en la bandeja, en el orden en que llegan del pipeline.
  const stages: string[] = [...(counts?.stages ?? [])];
  for (const c of conversations) {
    if (c.stageName && !stages.includes(c.stageName)) stages.push(c.stageName);
  }

  function clearQuery() {
    if (inputRef.current) inputRef.current.value = "";
    setQuery("");
    inputRef.current?.focus();
  }

  return (
    <div className="flex h-full flex-col">
      <header className="border-b px-4 pb-3 pt-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-[17px] font-bold tracking-tight">Bandeja</h2>
          <span className="font-mono text-[12px] text-text-3">{total}</span>
          <PhoneOptions className="ml-auto" active={filter !== "all" || inbox !== "all" || stage !== "all" || advisor !== "all"} />
          {(showEmail || enabledChannels.length > 0) && (
            <div data-phone-extra className="flex max-w-full items-center gap-1 overflow-x-auto md:ml-auto">
              {showEmail && <Link href="/inbox?channel=email" data-channel="email" title={emailUnread > 0 ? `Ver buzón de correo · ${emailUnread} sin leer` : "Ver buzón de correo"} aria-label="Ver buzón de correo" className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border text-text-3 hover:bg-accent">
                <span className="relative">
                  <Mail size={14} />
                  {emailUnread > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full border-[1.5px] border-background bg-brand px-0.5 text-[9px] font-bold leading-none text-brand-fg">
                      {emailUnread > 99 ? "99+" : emailUnread}
                    </span>
                  )}
                </span>
              </Link>}
              {/* Solo canales encendidos: un filtro de un canal apagado no filtra nada. */}
              {enabledChannels.map((ch) => {
                const on = inbox === ch;
                return (
                  <button
                    key={ch}
                    data-channel={ch}
                    onClick={() => setInbox(on ? "all" : ch)}
                    aria-pressed={on}
                    title={on ? "Ver todas las bandejas" : `Ver solo ${CHANNEL_LABEL[ch]}`}
                    className={cn(
                      "flex min-h-11 shrink-0 items-center gap-1 rounded-full border px-2 text-[11.5px] font-medium transition-colors",
                      on
                        ? "border-brand bg-brand-veil text-foreground"
                        : "text-text-3 hover:bg-accent",
                      inbox !== "all" && !on && "opacity-45"
                    )}
                  >
                    <ChannelBadge channel={ch} className="h-[13px] w-[13px] rounded-[4px]" />
                    {inboxCount(ch)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border-strong bg-background px-3.5 py-[7px] shadow-sm transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand-soft">
          <Search className="h-4 w-4 shrink-0 text-text-3" strokeWidth={1.7} />
          <input
            ref={inputRef}
            placeholder="Buscar por nombre o teléfono…"
            aria-label="Buscar conversación"
            defaultValue=""
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-transparent text-[13px] outline-none placeholder:text-text-3"
          />
          {query && (
            <button
              onClick={clearQuery}
              aria-label="Limpiar búsqueda"
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-text-3 hover:bg-accent hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          )}
        </div>
      </header>

      <div data-phone-extra className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2.5">
        {(
          [
            { id: "all", label: "Todas", count: allCount },
            { id: "unread", label: "No leídas", count: unreadCount },
            { id: "waiting", label: "Esperando respuesta", count: waitingCount },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[12.5px] font-semibold transition-colors",
              filter === f.id
                ? "border-brand bg-brand text-brand-fg"
                : "border-border-strong bg-background text-text-2 hover:border-text-3"
            )}
          >
            {f.label}
            <span
              className={cn(
                "rounded-full px-1.5 text-[11px]",
                filter === f.id ? "bg-brand-veil" : "bg-secondary text-text-3"
              )}
            >
              {f.count}
            </span>
          </button>
        ))}

        <select
          value={advisor}
          onChange={(e) => setAdvisor(e.target.value)}
          aria-label="Filtrar por asesor"
          className={cn(
            "min-h-11 min-w-[110px] max-w-[42%] truncate rounded-full border px-2 text-[12.5px] font-semibold transition-colors",
            advisor === "all"
              ? "border-border-strong bg-background text-text-2 hover:border-text-3"
              : "border-brand bg-brand text-brand-fg"
          )}
        >
          <option value="all">Todo el equipo</option>
          {advisors.map((member) => (
            <option key={member.userId} value={member.userId}>{member.name || member.email}</option>
          ))}
        </select>

        {stages.length > 0 && (
          <select
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            aria-label="Filtrar por etapa del embudo"
            className={cn(
              "ml-auto min-h-11 min-w-[110px] max-w-[42%] truncate rounded-full border px-2 text-[12.5px] font-semibold transition-colors",
              stage === "all"
                ? "border-border-strong bg-background text-text-2 hover:border-text-3"
                : "border-brand bg-brand text-brand-fg"
            )}
          >
            <option value="all">Toda etapa</option>
            {stages.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain">
        {loading ? (
          <p className="p-6 text-center text-xs text-text-3">Cargando…</p>
        ) : loadFailed && conversations.length === 0 ? (
          <LoadError
            message="No se pudo leer la bandeja."
            detail={`${loadFailureDetail || "La lista no llegó."} El detalle interno está en Ajustes → Diagnóstico.`}
            onRetry={onRetry}
          />
        ) : total === 0 ? (
          enabledChannels.length > 0
            ? <EmptyState />
            : <p className="p-4 text-sm text-text-2">No hay canales de chat visibles. Puedes mostrarlos en Ajustes → Módulos del panel.</p>
        ) : visible.length === 0 && (pageLoading || cursor) ? (
          <p className="p-6 text-center text-xs text-text-3">Buscando…</p>
        ) : visible.length === 0 ? (
          <p className="p-6 text-center text-xs text-text-3">
            {inbox === "all"
              ? "Sin resultados para este filtro."
              : `Todavía no hay conversaciones de ${CHANNEL_LABEL[inbox]}.`}
          </p>
        ) : (
          <ul>
            {visible.map((c) => {
              const unread = c.unreadCount > 0;
              const active = selectedId === c.id;
              return (
                <li key={c.id} className="relative border-b border-border">
                  {active && (
                    <span className="absolute inset-y-0 left-0 w-[3px] bg-brand" />
                  )}
                  <button
                    onClick={() => onSelect(c.id)}
                    className={cn(
                      "flex w-full items-start gap-[11px] px-4 py-[var(--row-py)] text-left transition-colors",
                      active ? "bg-[var(--bg-active)]" : "hover:bg-subtle"
                    )}
                  >
                    <span className="relative shrink-0">
                      <ContactAvatar name={c.contact.name} seed={c.contact.id} size="lg" />
                      {c.windowOpen && (
                        <span className="absolute bottom-0 right-0 h-[11px] w-[11px] rounded-full border-[2.5px] border-background bg-success" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          {multiChannel && <ChannelBadge channel={c.channel} />}
                          <span
                            className={cn(
                              "truncate text-sm",
                              unread ? "font-[680]" : "font-semibold"
                            )}
                          >
                            {c.contact.name}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "shrink-0 font-mono text-[10.5px] tracking-[0.02em]",
                            unread ? "font-semibold text-brand" : "text-text-3"
                          )}
                        >
                          {formatTime(c.lastMessageAt)}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "truncate text-[13px]",
                            unread ? "font-medium text-text-2" : "text-text-3"
                          )}
                        >
                          {previewText(c.preview)}
                        </span>
                        {unread && (
                          <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[10.5px] font-semibold text-brand-fg">
                            {c.unreadCount}
                          </span>
                        )}
                      </span>
                      <span className="mt-1.5 flex items-center gap-1.5">
                        {c.stageName && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-background px-2 py-0.5 text-[11px] font-medium text-text-2">
                            <span
                              className="h-[7px] w-[7px] rounded-full"
                              style={{
                                background: STAGE_DOT[c.stageName] ?? STAGE_DOT_FALLBACK,
                              }}
                            />
                            {c.stageName}
                          </span>
                        )}
                        {c.handoffAt && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-warning-soft bg-warning-tint px-2 py-0.5 text-[11px] text-warning-text">
                            <UserRound className="h-3 w-3" strokeWidth={1.7} />
                            Atención humana
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {cursor && (
          <div ref={moreRef} className="p-3 text-center text-xs text-text-3">
            {moreFailed ? (
              <button type="button" onClick={onLoadMore} className="min-h-11 px-3 underline">
                No se pudieron cargar más chats. Reintentar
              </button>
            ) : (
              "Cargando más chats…"
            )}
          </div>
        )}
      </div>
    </div>
  );
}
