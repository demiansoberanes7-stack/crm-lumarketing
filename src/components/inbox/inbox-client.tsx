"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, PanelRight, Trash2 } from "lucide-react";
import { cn, formatPhone } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import type { ConversationDto, MessageDto } from "@/lib/types";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { clientApiFailure } from "@/lib/client-api-failure";
import { ChannelBadge } from "@/components/channel-badge";
import { LoadError } from "@/components/load-error";
import { useEvents } from "@/components/use-events";
import { ConversationList } from "./conversation-list";
import { CommentsThread } from "./comments-thread";
import { MessageThread } from "./message-thread";
import { Composer } from "./composer";
import { ContactPanel } from "./contact-panel";
import { confirmAction } from "@/components/ui/confirm";

/**
 * Texto que ya salió del compositor pero cuyo POST todavía viaja. Existe solo
 * en el cliente: se pinta como burbuja "enviando" para que escribir el
 * siguiente renglón no espere a Meta (~1,5 s de ida y vuelta).
 */
type PendingOut = {
  id: string;
  conversationId: string;
  text: string;
  createdAt: string;
};

/**
 * `xl` es el umbral donde caben las tres columnas (lista + hilo + detalles).
 * Debajo, el panel de detalles flota sobre el hilo. Debe coincidir con el
 * breakpoint `xl:` que usan las clases de la sección de detalles.
 */
const PANEL_MEDIA_QUERY = "(min-width: 1280px)";
const isWideEnoughForPanel = () =>
  typeof window !== "undefined" && window.matchMedia(PANEL_MEDIA_QUERY).matches;

const CACHE_MAX_AGE_MS = 30 * 60 * 1000;

function readCache<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const envelope = JSON.parse(raw) as { savedAt?: number; value?: T };
    if (!envelope.savedAt || Date.now() - envelope.savedAt > CACHE_MAX_AGE_MS) {
      sessionStorage.removeItem(key);
      return null;
    }
    return envelope.value ?? null;
  } catch {
    return null;
  }
}

function writeCache(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), value }));
  } catch {
    return;
  }
}

export function InboxClient({
  channels,
  enabledChannels,
  showEmail,
  cacheScope,
}: {
  channels: readonly Channel[];
  enabledChannels: readonly Channel[];
  showEmail: boolean;
  cacheScope: string;
}) {
  const cachePrefix = `zorro.inbox.${cacheScope}`;
  const multiChannel = channels.length > 1;
  const [conversations, setConversations] = useState<ConversationDto[] | null>(
    null
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [listFailureDetail, setListFailureDetail] = useState("");
  const [listStale, setListStale] = useState(false);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [messagesFailed, setMessagesFailed] = useState(false);
  const [messagesStale, setMessagesStale] = useState(false);
  const [conversationDeleteError, setConversationDeleteError] = useState("");
  const [pending, setPending] = useState<PendingOut[]>([]);
  // Arranca cerrado: en pantallas angostas el panel de detalles es un cajón
  // ENCIMA del hilo, así que abrirlo por defecto taparía la conversación. El
  // efecto de abajo lo abre solo si de veras hay tres columnas de ancho.
  const [panelOpen, setPanelOpen] = useState(false);
  // Se incrementa con cada evento SSE que puede cambiar la etapa/lead o el
  // estado del agente: el panel de detalles lo observa y refetch en vivo.
  const [detailRev, setDetailRev] = useState(0);

  useEffect(() => {
    if (!isWideEnoughForPanel()) return;
    setPanelOpen(localStorage.getItem("zorro.panelOpen") !== "false");
  }, []);
  const togglePanel = useCallback((open: boolean) => {
    setPanelOpen(open);
    // La preferencia es de escritorio: abrir el cajón en el teléfono no debe
    // reescribir cómo queda la Bandeja en la computadora.
    if (isWideEnoughForPanel()) {
      localStorage.setItem("zorro.panelOpen", String(open));
    }
  }, []);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const lastFetchRef = useRef<string | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = useRef(0);
  const tmpSeq = useRef(0);
  // Los envíos salen en fila: el compositor ya no espera, pero WhatsApp debe
  // recibir "hola" antes que el renglón siguiente. Sin esta cadena, dos POST
  // simultáneos pueden llegar a Meta en desorden.
  const sendQueue = useRef<Promise<unknown>>(Promise.resolve());

  const refetchConversations = useCallback(async (force = false) => {
    if (force) {
      retryAttemptRef.current = 0;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    const res = await fetch("/api/conversations").catch(() => null);
    if (!res?.ok) {
      const failureDetail = await clientApiFailure(res, "/api/conversations");
      setListFailureDetail(failureDetail);
      const cached = readCache<ConversationDto[]>(`${cachePrefix}.conversations`);
      if (Array.isArray(cached) && cached.length > 0) {
        setConversations(cached.filter((c) => channels.includes(c.channel as Channel)));
        setListStale(true);
        setListFailed(false);
      } else {
        setListFailed(true);
        setListStale(false);
        setConversations((prev) => prev ?? []);
      }
      if (!retryTimerRef.current && retryAttemptRef.current < 3) {
        const delays = [1500, 4000, 10000];
        const delay = delays[retryAttemptRef.current] ?? 10000;
        retryAttemptRef.current += 1;
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          void refetchConversations();
        }, delay);
      }
      return;
    }
    const data = (await res.json()) as { conversations: ConversationDto[] };
    const visible = data.conversations.filter((c) => channels.includes(c.channel as Channel));
    setConversations(visible);
    writeCache(`${cachePrefix}.conversations`, visible);
    setListFailed(false);
    setListFailureDetail("");
    setListStale(false);
    retryAttemptRef.current = 0;
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = null;
    lastFetchRef.current = new Date().toISOString();
  }, [cachePrefix, channels]);

  const refetchMessages = useCallback(async (conversationId: string) => {
    const res = await fetch(
      `/api/conversations/${conversationId}/messages`
    ).catch(() => null);
    if (!res?.ok) {
      const cached = readCache<MessageDto[]>(`${cachePrefix}.messages.${conversationId}`);
      if (selectedIdRef.current === conversationId) {
        if (Array.isArray(cached)) {
          setMessages(cached);
          setMessagesStale(true);
          setMessagesFailed(false);
        } else {
          setMessagesFailed(true);
          setMessagesStale(false);
        }
      }
      return;
    }
    const data = (await res.json()) as { messages: MessageDto[] };
    writeCache(`${cachePrefix}.messages.${conversationId}`, data.messages);
    if (selectedIdRef.current === conversationId) {
      setMessages(data.messages);
      setMessagesFailed(false);
      setMessagesStale(false);
    }
  }, [cachePrefix]);

  useEffect(() => {
    void refetchConversations();
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [refetchConversations]);

  const select = useCallback(
    (id: string) => {
      setSelectedId(id);
      setConversationDeleteError("");
      setMessages([]);
      // El error del hilo anterior no debe seguir colgado en el nuevo.
      setMessagesFailed(false);
      setMessagesStale(false);
      void refetchMessages(id);
      void fetch(`/api/conversations/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ markRead: true }),
      });
    },
    [refetchMessages]
  );

  // Enlace directo desde Contactos/Pipeline: /inbox?contact=<id>
  const searchParams = useSearchParams();
  const contactParam = searchParams.get("contact");
  useEffect(() => {
    if (!contactParam || selectedIdRef.current) return;
    const match = conversations?.find((c) => c.contact.id === contactParam);
    if (match) select(match.id);
  }, [contactParam, conversations, select]);

  useEvents({
    onMessageNew: ({ conversationId, message }) => {
      if (selectedIdRef.current === conversationId) {
        const m = message as MessageDto;
        setMessages((prev) =>
          prev.some((x) => x.id === m.id) ? prev : [...prev, m]
        );
        void fetch(`/api/conversations/${conversationId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ markRead: true }),
        });
      }
      void refetchConversations();
      // Un entrante nuevo puede crear/mover el lead: refresca el panel.
      setDetailRev((v) => v + 1);
    },
    onMessageUpdated: ({ conversationId, message }) => {
      if (selectedIdRef.current !== conversationId) return;
      const updated = message as MessageDto;
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    },
    onMessageStatus: ({ conversationId, messageId, status, error }) => {
      if (selectedIdRef.current !== conversationId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                status: status as MessageDto["status"],
                error: error ?? null,
              }
            : m
        )
      );
    },
    onConversationUpdated: () => {
      void refetchConversations();
      // El agente movió de etapa o cambió el handoff: refresca el panel en vivo.
      setDetailRev((v) => v + 1);
    },
    onConversationDeleted: ({ conversationIds }) => {
      void refetchConversations();
      const currentId = selectedIdRef.current;
      if (!currentId || !conversationIds.includes(currentId)) return;
      setSelectedId(null);
      setMessages([]);
      setMessagesFailed(false);
      setMessagesStale(false);
      setPending((prev) => prev.filter((item) => !conversationIds.includes(item.conversationId)));
    },
    onReconnect: () => {
      // Catch-up tras reconexión (contrato sse.md): refetch completo.
      void refetchConversations();
      if (selectedIdRef.current) void refetchMessages(selectedIdRef.current);
      setDetailRev((v) => v + 1);
    },
  });

  const selected = conversations?.find((c) => c.id === selectedId) ?? null;

  /**
   * Hilo visible = lo confirmado + lo que aún viaja. El mensaje real puede
   * llegar por refetch o por SSE antes de que retiremos el provisional, así
   * que cada pendiente se empareja con UN mensaje real (no por texto suelto:
   * mandar "hola" dos veces seguidas no debe borrar la segunda burbuja).
   */
  const thread = useMemo(() => {
    const propios = pending.filter((p) => p.conversationId === selectedId);
    if (propios.length === 0) return messages;
    const emparejados = new Set<string>();
    const visibles = propios.filter((p) => {
      const real = messages.find(
        (m) =>
          !emparejados.has(m.id) &&
          m.direction === "out" &&
          m.text === p.text &&
          Date.parse(m.createdAt) >= Date.parse(p.createdAt) - 60_000
      );
      if (real) emparejados.add(real.id);
      return !real;
    });
    if (visibles.length === 0) return messages;
    return [
      ...messages,
      ...visibles.map<MessageDto>((p) => ({
        id: p.id,
        conversationId: p.conversationId,
        direction: "out",
        type: "text",
        text: p.text,
        status: "pending",
        error: null,
        aiGenerated: false,
        origin: "operator",
        media: null,
        comment: null,
        createdAt: p.createdAt,
      })),
    ];
  }, [messages, pending, selectedId]);

  /**
   * El compositor NO espera a que esto termine: limpia su campo al instante y
   * aquí se pinta la burbuja "enviando". Si el envío falla, la burbuja se
   * retira y el error vuelve al compositor, que devuelve el texto — un mensaje
   * jamás se pierde en silencio.
   */
  const sendText = useCallback(
    async (text: string): Promise<string | null> => {
      const conversationId = selectedIdRef.current;
      if (!conversationId) return "Sin conversación seleccionada";

      const tmpId = `tmp_${++tmpSeq.current}`;
      setPending((prev) => [
        ...prev,
        {
          id: tmpId,
          conversationId,
          text,
          createdAt: new Date().toISOString(),
        },
      ]);
      const drop = () => setPending((prev) => prev.filter((p) => p.id !== tmpId));

      const run = async (): Promise<string | null> => {
        const res = await fetch(`/api/conversations/${conversationId}/messages`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text }),
        }).catch(() => null);
        if (!res) {
          drop();
          return "Sin conexión con el servidor";
        }
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          drop();
          return data?.error?.message ?? "No se pudo enviar el mensaje";
        }
        // Primero traer el mensaje real, después quitar el provisional: al
        // revés, la burbuja parpadearía.
        await refetchMessages(conversationId);
        drop();
        void refetchConversations();
        return null;
      };

      const queued = sendQueue.current.then(run, run);
      sendQueue.current = queued.catch(() => null);
      return queued;
    },
    [refetchMessages, refetchConversations]
  );

  const patchConversation = useCallback(
    async (patch: { aiEnabled?: boolean; reactivate?: boolean }) => {
      if (!selectedIdRef.current) return;
      await fetch(`/api/conversations/${selectedIdRef.current}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      }).catch(() => null);
      void refetchConversations();
    },
    [refetchConversations]
  );

  const deleteSelectedConversation = useCallback(async () => {
    const conversationId = selectedIdRef.current;
    const conversation = conversations?.find((item) => item.id === conversationId);
    if (!conversationId || !conversation) return;
    if (!(await confirmAction({ title: `¿Eliminar la conversación con ${conversation.contact.name} y todos sus mensajes?`, description: "El cliente seguirá en Clientes. Si vuelve a escribir, se abrirá una conversación nueva.", confirmLabel: "Eliminar conversación", tone: "danger" }))) return;

    setConversationDeleteError("");
    const response = await fetch(`/api/conversations/${conversationId}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setConversationDeleteError(data?.error?.message ?? "No se pudo eliminar la conversación.");
      return;
    }

    setSelectedId(null);
    setMessages([]);
    setMessagesFailed(false);
    setMessagesStale(false);
    setPending((prev) => prev.filter((item) => item.conversationId !== conversationId));
    void refetchConversations();
  }, [conversations, refetchConversations]);

  return (
    <div className="flex h-full">
      {/* Móvil: una columna a la vez. La lista cede la pantalla completa al
          hilo en cuanto hay conversación elegida (patrón maestro-detalle). */}
      <section
        className={cn(
          "w-full shrink-0 overflow-hidden border-r md:w-[300px] lg:w-[360px]",
          selected && "max-md:hidden"
        )}
      >
        {listStale && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-warning-soft bg-warning-tint px-3 py-2 text-xs text-warning-text">
            <span className="min-w-0">Sin conexión con la bandeja. Mostrando la última lectura guardada. {listFailureDetail}</span>
            <button type="button" onClick={() => void refetchConversations(true)} className="underline">Reintentar ahora</button>
          </div>
        )}
        <ConversationList
          conversations={conversations}
          loadFailed={listFailed}
          loadFailureDetail={listFailureDetail}
          onRetry={() => void refetchConversations(true)}
          channels={channels}
          enabledChannels={enabledChannels}
          showEmail={showEmail}
          selectedId={selectedId}
          onSelect={select}
        />
      </section>

      <section
        data-chat-open={selected ? "" : undefined}
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          !selected && "max-md:hidden"
        )}
      >
        {selected ? (
          <>
            <header className="flex items-center justify-between gap-1 border-b bg-background px-1 max-md:pt-[env(safe-area-inset-top)] md:px-4 md:py-2.5">
              {/* Volver a la lista: en móvil el hilo ocupa toda la pantalla. */}
              <button
                onClick={() => setSelectedId(null)}
                aria-label="Volver a las conversaciones"
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-text-2 hover:bg-accent hover:text-foreground md:hidden"
              >
                <ChevronLeft className="h-5 w-5" strokeWidth={1.8} />
              </button>
              <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-3 md:p-1">
                <ContactAvatar
                  name={selected.contact.name}
                  seed={selected.contact.id}
                  size="md"
                  className="max-md:h-7 max-md:w-7 max-md:text-[10px]"
                />
                <div className="min-w-0">
                  <p className="flex min-w-0 items-center gap-1.5 text-sm font-bold leading-tight md:text-[15px] tracking-tight">
                    {multiChannel && <ChannelBadge channel={selected.channel} />}
                    <span className="truncate">{selected.contact.name}</span>
                  </p>
                  <p
                    className={cn(
                      "font-mono text-[10px] leading-tight tracking-[0.04em] md:mt-0.5 md:text-[10.5px]",
                      selected.windowOpen
                        ? "font-medium text-success-text"
                        : "text-text-3"
                    )}
                  >
                    {selected.humanAgentMode
                      ? "respuesta con agente humano"
                      : selected.windowOpen
                        ? "ventana abierta"
                        : selected.contact.phone
                          ? formatPhone(selected.contact.phone)
                          : // Instagram no tiene teléfono: decir "Sin teléfono"
                            // sería contestar una pregunta que nadie hizo.
                            CHANNEL_LABEL[selected.channel]}
                  </p>
                </div>
              </div>
              {!panelOpen && (
                <button
                  onClick={() => togglePanel(true)}
                  aria-label="Mostrar detalles"
                  className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border-border-strong text-text-3 transition-colors hover:border-text-3 md:border hover:text-foreground"
                >
                  <PanelRight className="h-4 w-4" strokeWidth={1.7} />
                </button>
              )}
              <button
                type="button"
                onClick={() => void deleteSelectedConversation()}
                aria-label="Eliminar conversación"
                title="Eliminar conversación"
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-destructive transition-colors hover:bg-destructive/10"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.8} />
              </button>
            </header>
            {conversationDeleteError && <p role="alert" className="border-b border-danger-soft bg-danger-tint px-3 py-2 text-xs text-danger-text">{conversationDeleteError}</p>}
            {messagesStale && !messagesFailed && (
              <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-warning-soft bg-warning-tint px-3 py-2 text-xs text-warning-text">
                <span>Sin conexión con el hilo. Mostrando mensajes guardados.</span>
                <button type="button" onClick={() => selectedIdRef.current && void refetchMessages(selectedIdRef.current)} className="underline">Reintentar ahora</button>
              </div>
            )}
            {messagesFailed && thread.length === 0 ? (
              <div className="thread-bg flex flex-1 flex-col">
                <LoadError
                  message="No se pudo cargar este hilo."
                  detail="El hilo en blanco es la lectura que no llegó, no un cliente que no escribió: los mensajes sí están guardados en la bandeja."
                  onRetry={() => {
                    if (selectedIdRef.current)
                      void refetchMessages(selectedIdRef.current);
                  }}
                />
              </div>
            ) : selected.channel === "comments" ? (
              <CommentsThread
                messages={thread}
                contactName={selected.contact.name}
              />
            ) : (
              <MessageThread messages={thread} />
            )}
            <Composer
              conversation={selected}
              onSend={sendText}
              onSent={() => {
                if (selectedIdRef.current)
                  void refetchMessages(selectedIdRef.current);
                void refetchConversations();
              }}
            />
          </>
        ) : (
          <div className="thread-bg flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="font-serif text-[24px] italic leading-tight text-text-2">
              Elige una conversación para ver el hilo
            </p>
            <p className="kicker">Bandeja · tiempo real</p>
          </div>
        )}
      </section>

      {/* Velo del cajón de detalles (solo donde no caben tres columnas). */}
      {panelOpen && selected && (
        <button
          aria-label="Cerrar los detalles"
          tabIndex={-1}
          onClick={() => togglePanel(false)}
          className="fixed inset-0 z-30 bg-overlay xl:hidden"
        />
      )}

      <section
        className={cn(
          "shrink-0 overflow-hidden border-l transition-[width] duration-200",
          // Debajo de xl no hay ancho para una tercera columna: el panel se
          // vuelve un cajón que entra desde la derecha, encima del hilo.
          "max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-40 max-xl:w-auto max-xl:bg-background max-xl:transition-transform",
          panelOpen && selected
            ? "w-[320px] max-xl:translate-x-0 max-xl:shadow-pop"
            : "w-0 border-l-0 max-xl:translate-x-full"
        )}
      >
        {selected && (
          <div className="h-full w-[320px] max-xl:w-[min(320px,88vw)]">
            <ContactPanel
              conversation={selected}
              refreshKey={detailRev}
              onPatchConversation={patchConversation}
              onAssignmentChanged={() => void refetchConversations()}
              onClose={() => togglePanel(false)}
            />
          </div>
        )}
      </section>
    </div>
  );
}
