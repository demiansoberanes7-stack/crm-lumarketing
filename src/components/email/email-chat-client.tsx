"use client";

import { UndoRing } from "@/components/effects/parts";
import { PhoneOptions } from "@/components/phone-options";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronDown,
  ChevronLeft,
  Mail,
  Pencil,
  Quote,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Paperclip,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { MAIL_SIGNAL } from "@/components/use-unread-count";
import { cn } from "@/lib/utils";
import { useTapAway } from "@/lib/use-tap-away";
import { matchesQuery } from "@/lib/search";
import { ContactAvatar } from "@/components/avatar";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ChannelBadge } from "@/components/channel-badge";
import { LoadError } from "@/components/load-error";
import { formatTime } from "@/components/inbox/helpers";
import { useLatestInView } from "@/components/inbox/use-latest-in-view";
import type { EmailChatThread } from "@/app/api/email/threads/route";
import { bufferToBase64 } from "@/lib/base64";
import { emailSnippet, parseEmailBody } from "@/lib/email-format";
import { EmailComposeDialog, type EmailAttachment } from "./email-compose-dialog";

type EmailAccount = { id: string; label: string | null; email: string; enabled: boolean };

function bubbleTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const days = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (days === 0) return "Hoy";
  if (days === 1) return "Ayer";
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });
}

function fullStamp(iso: string): string {
  return `${dayLabel(iso)} · ${bubbleTime(iso)}`;
}

/**
 * Un correo como tarjeta, no como burbuja de chat: el cuerpo propio primero,
 * la firma y el historial citado plegados. Así una respuesta de tres líneas
 * no arrastra media conversación encima.
 */
export function EmailMessageCard({
  message,
  participant,
}: {
  message: EmailChatThread["messages"][number];
  participant: EmailChatThread["participant"];
}) {
  const [showQuoted, setShowQuoted] = useState(false);
  const [showSignature, setShowSignature] = useState(false);
  const parsed = parseEmailBody(message.text);
  const out = message.direction === "outbound";
  const author = out ? "Tú" : participant.name;

  return (
    <article
      className={cn(
        "overflow-hidden rounded-xl border shadow-sm",
        out
          ? "border-bubble-out-border bg-bubble-out"
          : "border-border-strong bg-background"
      )}
    >
      <header
        className={cn(
          "flex items-center gap-2.5 border-b px-4 py-2.5",
          out ? "border-bubble-out-border" : "border-border"
        )}
      >
        <ContactAvatar
          name={author}
          seed={out ? "yo" : participant.email}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-tight">
            {author}
          </p>
          <p className="truncate font-mono text-[10px] tracking-[0.02em] text-text-3">
            {out ? `para ${participant.email}` : message.from}
          </p>
        </div>
        <time
          dateTime={message.createdAt}
          className="shrink-0 font-mono text-[10.5px] tracking-[0.02em] text-text-3"
        >
          {fullStamp(message.createdAt)}
        </time>
      </header>

      <div className="px-4 py-3.5">
        {parsed.main ? (
          <p className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.65]">
            {parsed.main}
          </p>
        ) : (
          <p className="text-[12.5px] italic text-text-3">(sin contenido)</p>
        )}

        {parsed.signature && (
          <div className="mt-3 border-t border-dashed border-border-strong pt-2">
            <button
              type="button"
              onClick={() => setShowSignature((v) => !v)}
              className="text-[11.5px] font-semibold text-text-3 transition-colors hover:text-foreground"
            >
              {showSignature ? "Ocultar firma" : "Mostrar firma"}
            </button>
            {showSignature && (
              <p className="mt-1 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-text-3">
                {parsed.signature}
              </p>
            )}
          </div>
        )}

        {parsed.quoted && (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setShowQuoted((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-background px-2.5 py-1 text-[11px] font-semibold text-text-2 transition-colors hover:border-text-3 hover:text-foreground"
            >
              <Quote className="h-3 w-3" strokeWidth={1.8} />
              {showQuoted ? "Ocultar historial citado" : "Mostrar historial citado"}
              <ChevronDown
                className={cn(
                  "h-3 w-3 transition-transform",
                  showQuoted && "rotate-180"
                )}
                strokeWidth={1.8}
              />
            </button>
            {showQuoted && (
              <blockquote className="mt-2 whitespace-pre-wrap break-words border-l-2 border-border-strong pl-3 text-[12.5px] leading-relaxed text-text-3">
                {parsed.quoted}
              </blockquote>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

const PickBox = ({ on }: { on: boolean }) => (
  <span aria-hidden className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded border", on ? "border-foreground bg-foreground text-background" : "border-text-3")}>
    {on && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
  </span>
);

/**
 * Buzón de correo con el MISMO diseño de la Bandeja (ConversationList /
 * InboxClient / Composer): mismo header con título y buscador en píldora,
 * mismos renglones con avatar, barra de acento activa y badge de no leídos,
 * mismo hilo con burujas y mismo compositor en píldora. El correo es una
 * bandeja más, no una pantalla ajena.
 */
export function EmailChatClient({ channels }: { channels: readonly Channel[] }) {
  const multiChannel = channels.length > 0;
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [threads, setThreads] = useState<EmailChatThread[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "archived">("all");
  const archivedView = filter === "archived";
  /** Hilos marcados; `null` = no se está eligiendo. */
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveNote, setArchiveNote] = useState<{ text: string; undoAt?: string } | null>(null);
  useTapAway(filter === "unread" && !picked, () => setFilter("all"));
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accountsFailed, setAccountsFailed] = useState(false);
  // La lista de hilos se lee aparte de las cuentas: reutilizar `error` del
  // compositor pintaría «no se pudieron cargar los correos» cuando lo que falló
  // fue un envío.
  const [threadsFailed, setThreadsFailed] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [sending, setSending] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [replyAttachments, setReplyAttachments] = useState<EmailAttachment[]>([]);
  const replyFileRef = useRef<HTMLInputElement>(null);
  const syncingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Rescate de lo tecleado ANTES de que hidratara el JS (mismo truco que
  // ConversationList): el input se pinta en el HTML del servidor.
  useEffect(() => {
    const typed = inputRef.current?.value ?? "";
    if (typed) setQuery(typed);
  }, []);

  const loadAccounts = useCallback(async () => {
    const res = await fetch("/api/email/accounts").catch(() => null);
    const data = res?.ok
      ? await res.json().catch(() => null)
      : null;
    if (!data || !Array.isArray(data.accounts)) {
      // Sin cuentas tampoco hay accountId y /threads nunca se pide: el 500
      // terminaba pintando «Sin correos todavía» en un buzón que sí tiene.
      setAccountsFailed(true);
      return;
    }
    const found: EmailAccount[] = data.accounts ?? [];
    setAccountsFailed(false);
    setAccounts(found);
    setAccountId((prev) => prev ?? found.find((a) => a.enabled)?.id ?? found[0]?.id ?? null);
  }, []);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  /** Al cambiar de vista, la respuesta de la anterior que llegue tarde se ignora. */
  const viewRef = useRef("");
  viewRef.current = `${accountId}:${archivedView}`;
  const refetch = useCallback(async (opts?: { silent?: boolean }) => {
    if (!accountId) return;
    const view = `${accountId}:${archivedView}`;
    // La sincronía que empezó en otra vista no debe pintar aquí su lista.
    if (viewRef.current !== view) return;
    if (!opts?.silent) setLoading(true);
    setError(null);
    const res = await fetch(`/api/email/threads?accountId=${accountId}${archivedView ? "&archived=1" : ""}`, { cache: "no-store" }).catch(() => null);
    if (viewRef.current !== view) return;
    if (res?.ok) {
      const data = await res.json().catch(() => ({ threads: [] }));
      setThreads(data.threads ?? []);
      setThreadsFailed(false);
    } else {
      setThreadsFailed(true);
      setError("No se pudieron cargar los correos.");
    }
    setLoading(false);
  }, [accountId, archivedView]);

  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;
  useEffect(() => { void refetch(); }, [refetch]);

  // Refresco por sondeo: el buzón no tiene SSE, igual que el contador de
  // correos sin leer de la Bandeja (que también sondea cada minuto).
  useEffect(() => {
    const id = setInterval(() => void refetch({ silent: true }), 60_000);
    return () => clearInterval(id);
  }, [refetch]);

  /**
   * Refresh manual = sincronía IMAP real, no solo releer la BD: sin esto el
   * botón daba la impresión de "actualizar" pero los correos nuevos solo
   * llegaban cuando el poller del servidor corría.
   */
  const syncMail = useCallback(async () => {
    if (!accountId || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setSyncError(null);
    const res = await fetch(`/api/email/accounts/${accountId}/sync`, { method: "POST" }).catch(() => null);
    syncingRef.current = false;
    setSyncing(false);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null);
      setSyncError(data?.error?.message ?? "No se pudo sincronizar el correo.");
    }
    await refetchRef.current();
  }, [accountId]);

  // Al entrar al buzón: pinta lo que ya hay y dispara una sincronía en
  // segundo plano para traer lo que haya llegado mientras no estabas.
  useEffect(() => { void syncMail(); }, [syncMail]);

  const selected = threads?.find((t) => t.id === selectedId) ?? null;

  const { box, content } = useLatestInView(selected?.id, selected?.messages.length ?? 0);

  function autogrow() {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }

  /** Al abrir un hilo se marcan como leídos sus correos entrantes. */
  function markRead(thread: EmailChatThread) {
    const unseen = thread.messages.filter((m) => m.direction === "inbound" && !m.seen);
    if (unseen.length === 0) return;
    void Promise.all(unseen.map((m) => fetch(`/api/email/messages/${m.id}`, { method: "PATCH" }).catch(() => null))).then(() => window.dispatchEvent(new Event(MAIL_SIGNAL)));
    setThreads((prev) =>
      (prev ?? []).map((t) =>
        t.id === thread.id
          ? { ...t, unread: false, unreadCount: 0, messages: t.messages.map((m) => ({ ...m, seen: true })) }
          : t
      )
    );
  }

  function select(thread: EmailChatThread) {
    setSelectedId(thread.id);
    setError(null);
    markRead(thread);
  }

  async function moveMail(body: { ids?: string[]; all?: true; at?: string }, archived: boolean) {
    if (!accountId || archiving) return;
    setArchiving(true);
    const res = await fetch("/api/email/archive", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accountId, archived, ...body }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { count?: number; at?: string; error?: { message?: string } } | null;
    setArchiving(false);
    if (!res?.ok) {
      setArchiveNote({ text: data?.error?.message ?? "No se pudo. Intenta de nuevo." });
      return;
    }
    window.dispatchEvent(new Event(MAIL_SIGNAL));
    const count = data?.count ?? 0;
    setPicked(null);
    setSelectedId(null);
    setArchiveNote({
      text: `${count === 1 ? "1 correo" : `${count} correos`} ${archived ? (count === 1 ? "archivado" : "archivados") : "de vuelta en el buzón"}.`,
      undoAt: archived && count > 0 ? data?.at : undefined,
    });
    await refetch({ silent: true });
  }

  async function erase() {
    if (!accountId || archiving || !chosen.length) return;
    const all = everything && !query.trim();
    const total = chosen.reduce((sum, t) => sum + t.messages.length, 0);
    const accepted = await confirmAction({
      title: all ? "¿Eliminar todos los correos archivados?" : total === 1 ? "¿Eliminar este correo para siempre?" : `¿Eliminar ${total} correos para siempre?`,
      description: "Se borran del CRM y no se pueden recuperar aquí. En tu servidor de correo siguen donde estaban.",
      confirmLabel: "Eliminar para siempre",
      tone: "danger",
    });
    if (!accepted) return;
    setArchiving(true);
    const res = await fetch("/api/email/archive", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accountId, ...(all ? { all: true } : { ids: chosen.flatMap((t) => t.messages.map((m) => m.id)) }) }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { count?: number; error?: { message?: string } } | null;
    setArchiving(false);
    if (!res?.ok) { setArchiveNote({ text: data?.error?.message ?? "No se pudo eliminar. Intenta de nuevo." }); return; }
    setPicked(null);
    setSelectedId(null);
    setArchiveNote({ text: data?.count === 1 ? "1 correo eliminado para siempre." : `${data?.count ?? 0} correos eliminados para siempre.` });
    await refetch({ silent: true });
  }

  function togglePick(id: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  async function sendReply() {
    if (!selected || !replyBody.trim() || !accountId) return;
    setSending(true);
    setError(null);
    const last = selected.messages[selected.messages.length - 1];
    const res = await fetch("/api/email/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        accountId,
        to: selected.participant.email,
        subject: selected.subject.startsWith("Re:") ? selected.subject : `Re: ${selected.subject}`,
        text: replyBody.trim(),
        // El Message-ID RFC (no el id de BD): es lo que el cliente de correo
        // usa para hilar. Apunta al último mensaje del hilo sin importar la
        // dirección — así dos respuestas seguidas del agente no rompen el hilo.
        inReplyTo: last?.messageId ?? null,
        attachments: replyAttachments.length > 0 ? replyAttachments : undefined,
      }),
    }).catch(() => null);
    setSending(false);
    if (res?.ok) {
      setReplyBody("");
      setReplyAttachments([]);
      if (taRef.current) taRef.current.style.height = "auto";
      await refetch({ silent: true });
    } else {
      const data = await res?.json().catch(() => null);
      setError(data?.error?.message ?? "No se pudo enviar la respuesta.");
      // Lo que no salió vuelve al campo: nada se pierde en silencio.
      setReplyBody((actual) => actual);
      taRef.current?.focus();
      setTimeout(autogrow, 0);
    }
  }

  async function handleReplyFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files) return;
    const next: EmailAttachment[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 10 * 1024 * 1024) {
        setError(`El archivo ${file.name} supera 10MB`);
        continue;
      }
      const buffer = await file.arrayBuffer();
      next.push({ filename: file.name, content: bufferToBase64(buffer), contentType: file.type || "application/octet-stream" });
    }
    setReplyAttachments((prev) => [...prev, ...next]);
    if (replyFileRef.current) replyFileRef.current.value = "";
  }

  const list = threads ?? [];
  const searched = list.filter((t) =>
    matchesQuery(query, { text: [t.participant.name, t.participant.email, t.subject] })
  );
  const visible = filter === "unread" ? searched.filter((t) => t.unread) : searched;
  const unreadThreads = searched.filter((t) => t.unread).length;
  const firstLoad = threads === null;
  // Solo cuenta lo que se ve: un hilo elegido que el buscador escondió no se archiva a ciegas.
  const chosen = picked ? visible.filter((t) => picked.has(t.id)) : [];
  const everything = chosen.length > 0 && chosen.length === visible.length;
  const bulk = () => {
    // Sin filtro, «todos» es todo el buzón, también lo que no cupo en la lista.
    if (everything && filter === "all" && !query.trim()) void moveMail({ all: true }, true);
    else void moveMail({ ids: chosen.flatMap((t) => t.messages.map((m) => m.id)) }, !archivedView);
  };

  if (accounts.length > 1 && !accountId) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="font-serif text-[21px] italic leading-tight text-foreground">
          Elige una cuenta de correo
        </p>
        <p className="text-xs text-text-3">Para ver sus conversaciones, selecciona el buzón en el panel izquierdo.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full">
      {/* ═══ LISTA DE HILOS ═══ */}
      <section
        className={cn(
          "flex w-full shrink-0 flex-col overflow-hidden border-r md:w-[300px] lg:w-[360px]",
          selected && "max-md:hidden"
        )}
      >
        <header className="border-b px-4 pb-3 pt-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="text-[17px] font-bold tracking-tight">Buzón</h2>
            <span className="font-mono text-[12px] text-text-3">{list.length}</span>
            <PhoneOptions className="ml-auto" active={filter !== "all"} />
            <div data-phone-extra="close" className="flex max-w-full items-center gap-1 overflow-x-auto md:ml-auto">
              <Button
                onClick={() => setComposeOpen(true)}
                disabled={!accountId}
                size="sm"
                className="h-9 shrink-0"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.8} /> Redactar
              </Button>
              <Link
                href="/inbox"
                className="flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border-strong px-2.5 text-[12.5px] font-semibold text-text-2 transition-colors hover:border-text-3 hover:bg-accent"
              >
                Bandeja
              </Link>
              {multiChannel &&
                channels.map((ch) => (
                  <Link
                    key={ch}
                    href={`/inbox?channel=${ch}`}
                    title={CHANNEL_LABEL[ch]}
                    aria-label={CHANNEL_LABEL[ch]}
                    className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-border-strong text-text-3 transition-colors hover:border-text-3 hover:bg-accent hover:text-foreground"
                  >
                    <ChannelBadge channel={ch} className="h-[14px] w-[14px] rounded-[4px]" />
                  </Link>
                ))}
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-border-strong bg-background px-3.5 py-[7px] shadow-sm transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand-soft">
            <Search className="h-4 w-4 shrink-0 text-text-3" strokeWidth={1.7} />
            <input
              ref={inputRef}
              placeholder="Buscar por nombre, correo o asunto…"
              aria-label="Buscar correo"
              defaultValue=""
              onChange={(e) => setQuery(e.target.value)}
              className="w-full bg-transparent text-[13px] outline-none placeholder:text-text-3"
            />
            {query && (
              <button
                onClick={() => {
                  if (inputRef.current) inputRef.current.value = "";
                  setQuery("");
                  inputRef.current?.focus();
                }}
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
              { id: "all", label: "Todas", count: searched.length },
              { id: "unread", label: "No leídas", count: unreadThreads },
              { id: "archived", label: "Archivados", count: searched.length },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              onClick={() => {
                if (archivedView !== (f.id === "archived")) { setThreads(null); setSelectedId(null); }
                setPicked(null);
                setFilter(f.id);
              }}
              className={cn(
                "flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[12.5px] font-semibold transition-colors",
                filter === f.id
                  ? "border-brand bg-brand text-brand-fg"
                  : "border-border-strong bg-background text-text-2 hover:border-text-3"
              )}
            >
              {f.label}
              {(f.id === "archived") === archivedView && (
                <span
                  className={cn(
                    "rounded-full px-1.5 text-[11px]",
                    filter === f.id ? "bg-brand-veil" : "bg-secondary text-text-3"
                  )}
                >
                  {f.count}
                </span>
              )}
            </button>
          ))}
          {accounts.length > 1 && (
            <select
              value={accountId ?? ""}
              onChange={(e) => { setAccountId(e.target.value); setSelectedId(null); setPicked(null); setArchiveNote(null); }}
              aria-label="Cuenta de correo"
              className="ml-auto min-h-11 min-w-[110px] max-w-[42%] truncate rounded-full border border-border-strong bg-background px-2 text-[12.5px] font-semibold text-text-2 transition-colors hover:border-text-3"
            >
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.label ?? a.email}</option>)}
            </select>
          )}
          <Button
            variant="ghost"
            size="icon"
            className={cn("ml-auto h-11 w-11 shrink-0", accounts.length <= 1 && "ml-0")}
            onClick={() => void syncMail()}
            disabled={syncing || !accountId}
            aria-label="Sincronizar correo"
            title="Sincronizar correo"
          >
            <RefreshCw className={cn("h-4 w-4", (syncing || loading) && "animate-spin")} strokeWidth={1.7} />
          </Button>
        </div>

        {(picked || visible.length > 0) && (
          <div data-mail-bulk className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2">
            {picked ? (
              <>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={everything ? true : chosen.length ? "mixed" : false}
                  onClick={() => setPicked(everything ? new Set() : new Set(visible.map((t) => t.id)))}
                  className="flex min-h-11 items-center gap-2 text-[13px] font-semibold"
                >
                  <PickBox on={everything} />
                  {chosen.length ? `${chosen.length} de ${visible.length}` : "Todos"}
                </button>
                {archivedView && <Button size="sm" variant="destructive" className="ml-auto min-h-11" disabled={!chosen.length || archiving} onClick={() => void erase()}><Trash2 className="h-4 w-4" strokeWidth={1.8} /> Eliminar</Button>}
                <Button size="sm" className={cn("min-h-11", !archivedView && "ml-auto")} disabled={!chosen.length || archiving} onClick={bulk}>
                  {archivedView ? <ArchiveRestore className="h-4 w-4" strokeWidth={1.8} /> : <Archive className="h-4 w-4" strokeWidth={1.8} />}
                  {archivedView ? "Devolver al buzón" : everything ? "Archivar todos" : "Archivar"}
                </Button>
                <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setPicked(null)}>Cancelar</Button>
              </>
            ) : (
              <button type="button" onClick={() => { setPicked(new Set()); setArchiveNote(null); }} className="flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-text-2 hover:text-foreground">
                {archivedView ? <ArchiveRestore className="h-4 w-4" strokeWidth={1.8} /> : <Archive className="h-4 w-4" strokeWidth={1.8} />}
                {archivedView ? "Devolver o eliminar" : "Archivar correos"}
              </button>
            )}
          </div>
        )}

        {archiveNote && (
          <p role="status" className="flex items-center justify-between gap-2 border-b px-4 py-1 text-[13px]">
            <span className="flex items-center gap-2">{archiveNote.undoAt && <UndoRing key={archiveNote.undoAt} onEnd={() => setArchiveNote(null)} />}{archiveNote.text}</span>
            {archiveNote.undoAt && (
              <button type="button" className="min-h-11 shrink-0 font-semibold underline underline-offset-4" onClick={() => void moveMail({ at: archiveNote.undoAt }, false)}>Deshacer</button>
            )}
          </p>
        )}

        {syncError && (
          <p role="alert" className="border-b px-4 py-2.5 text-xs text-danger-text">
            {syncError}
          </p>
        )}

        <div className="flex-1 overflow-y-auto overscroll-contain">
          {firstLoad && loading ? (
            <p className="p-6 text-center text-xs text-text-3">Cargando…</p>
          ) : list.length === 0 && (accountsFailed || threadsFailed) ? (
            <LoadError
              message={
                accountsFailed
                  ? "No se pudo leer tu buzón de correo."
                  : "No se pudieron cargar los correos."
              }
              detail="«Sin correos todavía» solo lo diría una lectura correcta. Aquí la lectura falló, así que los mensajes sí pueden estar esperando: reintenta antes de dar el buzón por vacío."
              onRetry={() => {
                if (accountsFailed) void loadAccounts();
                else void refetch();
              }}
            />
          ) : list.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="font-serif text-[21px] italic leading-tight text-foreground">
                {archivedView ? "No has archivado correos" : "Sin correos todavía"}
              </p>
              <p className="text-xs text-text-3">
                {archivedView ? "Lo que archives se guarda aquí y puedes devolverlo cuando quieras." : "Los mensajes que lleguen a tu buzón aparecerán aquí en tiempo real."}
              </p>
            </div>
          ) : visible.length === 0 ? (
            <p className="p-6 text-center text-xs text-text-3">
              Sin resultados para este filtro.
            </p>
          ) : (
            <ul>
              {visible.map((t) => {
                const unread = t.unread;
                const active = selectedId === t.id;
                const snippet =
                  emailSnippet(t.messages[t.messages.length - 1]?.text ?? null) ||
                  "(sin contenido)";
                return (
                  <li key={t.id} className="relative border-b border-border">
                    {active && (
                      <span className="absolute inset-y-0 left-0 w-[3px] bg-brand" />
                    )}
                    <button
                      onClick={() => (picked ? togglePick(t.id) : select(t))}
                      {...(picked ? { role: "checkbox", "aria-checked": picked.has(t.id) } : {})}
                      className={cn(
                        "flex w-full items-start gap-[11px] px-4 py-[var(--row-py)] text-left transition-colors",
                        active ? "bg-[var(--bg-active)]" : "hover:bg-subtle"
                      )}
                    >
                      {picked ? <span className="flex h-10 w-10 shrink-0 items-center justify-center"><PickBox on={picked.has(t.id)} /></span> : <ContactAvatar
                        name={t.participant.name}
                        seed={t.participant.email}
                        size="lg"
                      />}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              "truncate text-sm",
                              unread ? "font-[680]" : "font-semibold"
                            )}
                          >
                            {t.participant.name}
                          </span>
                          <span
                            className={cn(
                              "shrink-0 font-mono text-[10.5px] tracking-[0.02em]",
                              unread ? "font-semibold text-brand" : "text-text-3"
                            )}
                          >
                            {formatTime(t.latestAt)}
                          </span>
                        </span>
                        <span className="mt-0.5 flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              "truncate text-[13px]",
                              unread ? "font-medium text-text-2" : "text-text-3"
                            )}
                          >
                            {t.subject}
                          </span>
                          {unread && t.unreadCount > 0 && (
                            <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[10.5px] font-semibold text-brand-fg">
                              {t.unreadCount > 99 ? "99+" : t.unreadCount}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block truncate text-[13px] text-text-3">
                          {snippet}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* ═══ HILO EN CHAT ═══ */}
      <section data-keep-filters
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          !selected && "max-md:hidden"
        )}
      >
        {selected ? (
          <>
            <header className="flex items-center justify-between gap-1 border-b bg-background px-2 py-2.5 md:px-4">
              <button
                onClick={() => setSelectedId(null)}
                aria-label="Volver a los correos"
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-text-2 hover:bg-accent hover:text-foreground md:hidden"
              >
                <ChevronLeft className="h-5 w-5" strokeWidth={1.8} />
              </button>
              <div className="flex min-w-0 flex-1 items-center gap-3 p-1">
                <ContactAvatar
                  name={selected.participant.name}
                  seed={selected.participant.email}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-bold leading-tight tracking-tight">
                    {selected.participant.name}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10.5px] tracking-[0.04em] text-text-3">
                    {selected.participant.email}
                  </p>
                </div>
              </div>
              <span className="ml-auto hidden max-w-[40%] min-w-0 truncate text-xs text-text-3 sm:block">
                {selected.subject}
              </span>
            </header>

            <div
              ref={box}
              className="thread-bg flex flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-5 sm:px-[5%]"
            >
              <div ref={content} className="mx-auto flex w-full max-w-[820px] flex-col gap-3">
                <div className="rounded-xl border border-border-strong bg-background px-4 py-3 shadow-sm">
                  <p className="kicker text-text-3">Asunto</p>
                  <h3 className="mt-0.5 text-[16px] font-semibold leading-snug tracking-tight">
                    {selected.subject}
                  </h3>
                  <p className="mt-1 text-[11px] text-text-3">
                    {selected.messages.length}{" "}
                    {selected.messages.length === 1 ? "mensaje" : "mensajes"} ·{" "}
                    {selected.participant.name}
                  </p>
                </div>
                {selected.messages.map((m) => (
                  <EmailMessageCard
                    key={m.id}
                    message={m}
                    participant={selected.participant}
                  />
                ))}
              </div>
            </div>

            {/* Compositor en píldora, idéntico al de la Bandeja */}
            <div className="border-t bg-background px-[18px] pb-[calc(0.875rem+env(safe-area-inset-bottom))] pt-3">
              {replyAttachments.length > 0 && (
                <div className="mb-2.5 space-y-1.5">
                  {replyAttachments.map((a, i) => (
                    <div key={i} className="flex items-center gap-2.5 rounded-md border bg-subtle p-2.5">
                      <Paperclip className="h-5 w-5 shrink-0 text-brand" strokeWidth={1.5} />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.filename}</span>
                      <button
                        type="button"
                        onClick={() => setReplyAttachments((prev) => prev.filter((_, j) => j !== i))}
                        aria-label={`Quitar ${a.filename}`}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded text-text-3 hover:bg-secondary hover:text-foreground"
                      >
                        <X className="h-4 w-4" strokeWidth={1.7} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex items-end gap-2 rounded-[23px] border border-border-strong bg-background py-1.5 pl-2 pr-1.5 shadow-sm transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand-soft">
                <input
                  ref={replyFileRef}
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleReplyFiles(e)}
                />
                <button
                  onClick={() => replyFileRef.current?.click()}
                  aria-label="Adjuntar archivo"
                  title="Adjuntar archivo"
                  className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded text-text-3 transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <Paperclip className="h-[18px] w-[18px]" strokeWidth={1.7} />
                </button>
                <textarea
                  ref={taRef}
                  rows={1}
                  value={replyBody}
                  onFocus={(event) => {
                    const textarea = event.currentTarget;
                    window.setTimeout(() => textarea.scrollIntoView({ block: "nearest" }), 120);
                  }}
                  onChange={(e) => {
                    setReplyBody(e.target.value);
                    autogrow();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void sendReply();
                    }
                  }}
                  placeholder={`Responder a ${selected.participant.name}…`}
                  className="max-h-[120px] min-w-0 flex-1 resize-none self-center bg-transparent py-1 text-sm leading-relaxed outline-none placeholder:text-text-3"
                />
                <button
                  onClick={() => void sendReply()}
                  disabled={sending || !replyBody.trim()}
                  aria-label="Enviar"
                  className={cn(
                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-brand-fg transition-[opacity,background-color] hover:bg-brand-hover",
                    (sending || !replyBody.trim()) && "opacity-40"
                  )}
                >
                  <Send className="h-4 w-4" strokeWidth={1.7} />
                </button>
              </div>
              <div className="mt-1.5 flex items-center justify-between">
                {error ? <p className="text-xs text-destructive">{error}</p> : <span />}
                <p className="font-mono text-[10.5px] tracking-[0.04em] text-text-3">
                  Enter para enviar · Shift + Enter nueva línea
                </p>
              </div>
            </div>
          </>
        ) : (
          <div className="thread-bg flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="font-serif text-[24px] italic leading-tight text-text-2">
              Elige una conversación para ver el hilo
            </p>
            <p className="kicker">
              <Mail className="mr-1 inline h-3 w-3 align-[-2px]" strokeWidth={1.8} />
              Buzón · correo entrante
            </p>
          </div>
        )}
      </section>

      {composeOpen && accountId && (
        <EmailComposeDialog
          accountId={accountId}
          onClose={() => setComposeOpen(false)}
          onSent={() => { void refetch({ silent: true }); void syncMail(); }}
        />
      )}
    </div>
  );
}
