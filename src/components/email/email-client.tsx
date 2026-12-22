"use client";

import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import {
  Archive,
  ArrowLeft,
  Mail,
  MoreHorizontal,
  Paperclip,
  Pencil,
  RefreshCw,
  Reply,
  Search,
  Send,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NewAccountDialog } from "./new-account-dialog";
import Link from "next/link";
import { groupEmailThreads } from "./threading";
import { bufferToBase64 } from "@/lib/base64";

type EmailAccount = {
  id: string;
  label: string | null;
  email: string;
  enabled: boolean;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  username: string;
};

type EmailMessage = {
  id: string;
  from: string;
  messageId: string;
  threadId: string | null;
  direction: "inbound" | "outbound";
  to: { value: Array<{ address: string; name: string }> };
  cc?: { value: Array<{ address: string; name: string }> } | null;
  subject: string;
  bodyText: string | null;
  createdAt: string;
  seen: boolean;
};

function getInitials(name: string): string {
  return name
    .replace(/["<>]/g, "")
    .split(/[@\s]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function getAvatarStyle(name: string): { backgroundColor: string; color: string } {
  const palette = [
    { backgroundColor: "var(--accent-tint)", color: "var(--accent-text)" },
    { backgroundColor: "var(--success-tint)", color: "var(--success-text)" },
    { backgroundColor: "var(--warning-tint)", color: "var(--warning-text)" },
    { backgroundColor: "var(--danger-tint)", color: "var(--danger-text)" },
    { backgroundColor: "var(--info-tint)", color: "var(--info-text)" },
    { backgroundColor: "var(--bg-panel)", color: "var(--text-2)" },
  ];
  let hash = 0;
  for (const ch of name) hash = ((hash << 5) - hash + ch.charCodeAt(0)) | 0;
  return palette[Math.abs(hash) % palette.length]!;
}

function formatTime(dateStr: string): string {
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays === 0) {
    return d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  }
  if (diffDays === 1) return "Ayer";
  if (diffDays < 7) {
    return d.toLocaleDateString("es-MX", { weekday: "short" });
  }
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}

function getPreview(text: string | null, max = 80): string {
  if (!text) return "(sin contenido)";
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? clean.slice(0, max) + "..." : clean;
}

export function EmailClient({ settingsOnly = false }: { settingsOnly?: boolean }) {
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState<EmailAccount | undefined>();
  const [testing, setTesting] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [loadFailed, setLoadFailed] = useState({ accounts: false, messages: false });
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null);
  const [messages, setMessages] = useState<EmailMessage[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<string | null>(null);
  const [showNewAccount, setShowNewAccount] = useState(false);
  const [showCompose, setShowCompose] = useState(false);
  const [showReply, setShowReply] = useState(false);
  const [replyOptionsOpen, setReplyOptionsOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncCount, setSyncCount] = useState<number | null>(null);
  const [replyTo, setReplyTo] = useState("");
  const [replySubject, setReplySubject] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [composeTo, setComposeTo] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [sending, setSending] = useState(false);
  const [attachments, setAttachments] = useState<{ filename: string; content: string; contentType: string }[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const threads = useMemo(() => groupEmailThreads(messages), [messages]);
  const selectedMsg = messages.find((m) => m.id === selectedMessage);
  const selectedThread = selectedMsg
    ? threads.find((thread) => thread.messages.some((message) => message.id === selectedMsg.id)) ?? null
    : null;
  const selectedThreadMessages = selectedThread?.messages ?? (selectedMsg ? [selectedMsg] : []);
  const replyRecipient = selectedMsg
    ? selectedMsg.direction === "inbound"
      ? selectedMsg.from
      : [...selectedThreadMessages].reverse().find((message) => message.direction === "inbound")?.from
        ?? selectedMsg.to.value[0]?.address
        ?? ""
    : "";

  const refetchAccounts = useCallback(async () => {
    const res = await fetch("/api/email/accounts").catch(() => null);
    if (!res?.ok) {
      setLoadFailed((current) => ({ ...current, accounts: true }));
      return;
    }
    const data = (await res.json()) as { accounts: EmailAccount[] };
    setAccounts(data.accounts);
    setLoadFailed((current) => ({ ...current, accounts: false }));
  }, []);

  const refetchMessages = useCallback(async (accountId: string) => {
    const res = await fetch(`/api/email/messages?accountId=${accountId}`).catch(() => null);
    if (!res?.ok) {
      setLoadFailed((current) => ({ ...current, messages: true }));
      return;
    }
    const data = (await res.json()) as { messages: EmailMessage[] };
    setMessages(data.messages);
    setLoadFailed((current) => ({ ...current, messages: false }));
  }, []);

  useEffect(() => { void refetchAccounts(); }, [refetchAccounts]);

  useEffect(() => {
    if (selectedAccount) {
      setMessages([]);
      setSelectedMessage(null);
      void refetchMessages(selectedAccount);
    }
  }, [selectedAccount, refetchMessages]);

  const handleSync = async () => {
    if (!selectedAccount) return;
    setSyncing(true);
    setError("");
    setSyncCount(null);
    const res = await fetch(`/api/email/accounts/${selectedAccount}/sync`, { method: "POST" }).catch(() => null);
    setSyncing(false);
    if (res?.ok) {
      const data = (await res.json()) as { synced: number };
      setSyncCount(data.synced);
      void refetchMessages(selectedAccount);
    } else {
      const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo sincronizar. Revisa Diagnóstico para ver el error técnico.");
    }
  };

  const handleSelectMessage = (id: string) => {
    setSelectedMessage(id);
    setShowReply(false);
    setReplyOptionsOpen(false);
    const thread = threads.find((item) => item.messages.some((message) => message.id === id));
    const unreadIds = (thread?.messages ?? []).filter((message) => !message.seen && message.direction === "inbound").map((message) => message.id);
    if (unreadIds.length) {
      setMessages((prev) => prev.map((message) => unreadIds.includes(message.id) ? { ...message, seen: true } : message));
      for (const messageId of unreadIds) {
        void fetch(`/api/email/messages/${messageId}`, { method: "PATCH" });
      }
    }
  };

  const handleBack = () => { setSelectedMessage(null); setShowReply(false); setReplyOptionsOpen(false); };

  const handleDeleteMessage = async () => {
    if (!selectedMessage || !selectedAccount) return;
    const res = await fetch(`/api/email/messages/${selectedMessage}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) {
      setMessages((prev) => prev.filter((m) => m.id !== selectedMessage));
      setSelectedMessage(null);
    } else {
      setError("No se pudo eliminar el mensaje.");
    }
  };

  const handleOpenReply = () => {
    const msg = selectedMsg;
    if (!msg) return;
    setReplyTo(replyRecipient);
    setReplySubject(msg.subject.startsWith("Re:") ? msg.subject : `Re: ${msg.subject}`);
    setReplyBody("");
    setAttachments([]);
    setReplyOptionsOpen(false);
    setShowReply(true);
  };

  useEffect(() => {
    if (showReply) replyTextareaRef.current?.focus();
  }, [showReply]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const newAttachments: { filename: string; content: string; contentType: string }[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 10 * 1024 * 1024) { setError(`El archivo ${file.name} supera 10MB`); continue; }
      const buffer = await file.arrayBuffer();
      const base64 = bufferToBase64(buffer);
      newAttachments.push({ filename: file.name, content: base64, contentType: file.type || "application/octet-stream" });
    }
    setAttachments((prev) => [...prev, ...newAttachments]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAccount) return;
    setSending(true);
    setError("");
    const response = await fetch("/api/email/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        accountId: selectedAccount,
        to: replyTo,
        subject: replySubject,
        text: replyBody,
        inReplyTo: messages.find((m) => m.id === selectedMessage)?.messageId,
        attachments: attachments.length > 0 ? attachments : undefined,
      }),
    }).catch(() => null);
    setSending(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo enviar el correo.");
      return;
    }
    void refetchMessages(selectedAccount);
    setShowReply(false);
    setReplyTo("");
    setReplySubject("");
    setReplyBody("");
    setReplyOptionsOpen(false);
    setAttachments([]);
  };

  const handleSendCompose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAccount) return;
    setSending(true);
    setError("");
    const response = await fetch("/api/email/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        accountId: selectedAccount,
        to: composeTo,
        subject: composeSubject,
        text: composeBody,
        attachments: attachments.length > 0 ? attachments : undefined,
      }),
    }).catch(() => null);
    setSending(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo enviar el correo.");
      return;
    }
    void refetchMessages(selectedAccount);
    setShowCompose(false);
    setComposeTo("");
    setComposeSubject("");
    setComposeBody("");
    setAttachments([]);
  };

  const filteredThreads = threads.filter((thread) => {
    if (filter === "unread" && !thread.unread) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      return thread.messages.some((message) => `${message.subject} ${message.from} ${message.bodyText ?? ""}`.toLowerCase().includes(q));
    }
    return true;
  });

  return (
    <div className="flex h-full flex-col bg-background">
      {/* ═══ TOP BAR ═══ */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5">
        <div className="flex shrink-0 items-center gap-2">
          <Mail className="h-5 w-5 text-muted-foreground" />
          <span className="text-sm font-semibold tracking-tight">Correo</span>
        </div>
        {selectedAccount && (
          <div className="relative order-3 w-full min-w-0 sm:order-none sm:ml-4 sm:max-w-xl sm:flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchRef}
              type="text"
              placeholder="Buscar en el correo"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="ui-control h-9 rounded-full bg-subtle pl-10 pr-4 focus-visible:bg-card"
            />
          </div>
        )}
        <div className="ml-auto flex items-center gap-1">
          {selectedAccount && (
            <>
              <Button variant="ghost" size="sm" onClick={handleSync} disabled={syncing} className="rounded-full" aria-label="Sincronizar">
                <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
              </Button>
              {syncCount !== null && (
                <span className="mr-2 text-xs text-muted-foreground">{syncCount} nuevos</span>
              )}
            </>
          )}
          <Link href="/settings/email" className="rounded px-2 py-1 text-xs text-muted-foreground hover:bg-hover hover:text-foreground">
            Configurar
          </Link>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden sm:flex-row">
        {/* ═══ LEFT SIDEBAR ═══ */}
        <aside className={settingsOnly ? "flex max-h-[45vh] w-full shrink-0 flex-col overflow-hidden border-b sm:max-h-none sm:w-[260px] sm:border-b-0 sm:border-r" : "flex max-h-[45vh] w-full shrink-0 flex-col overflow-hidden border-b sm:max-h-none sm:w-[260px] sm:border-b-0 sm:border-r"}>
          <div className="p-3">
            <Button
              className="w-full justify-start gap-2 rounded-full px-4"
              onClick={() => { setEditing(undefined); setShowCompose(true); }}
            >
              <Pencil className="h-4 w-4" />
              Redactar
            </Button>
          </div>

          <nav className="min-h-0 flex-1 overflow-y-auto px-2">
            <button
              onClick={() => setSelectedAccount(null)}
              aria-current={!selectedAccount ? "page" : undefined}
              className={`mb-0.5 flex w-full items-center gap-3 rounded-full px-3 py-2 text-sm transition-colors hover:bg-hover ${!selectedAccount ? "bg-primary-tint font-medium text-primary-text" : "text-foreground"}`}
            >
              <Mail className="h-4 w-4" />
              Bandeja de entrada
            </button>

            <div className="my-3 flex items-center justify-between px-3">
              <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Cuentas
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 min-h-6 px-2 text-[11px] text-primary-text hover:bg-primary-tint hover:text-primary-hover"
                onClick={() => { setEditing(undefined); setShowNewAccount(true); }}
              >
                + Nueva
              </Button>
            </div>

            {accounts.length === 0 && loadFailed.accounts && (
              <div className="px-3 py-4 text-center">
                <p className="text-xs text-muted-foreground">
                  No se pudieron leer las cuentas de correo: la lista no llegó,
                  no es que no tengas ninguna.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 rounded-full text-xs"
                  onClick={() => { void refetchAccounts(); }}
                >
                  Reintentar
                </Button>
              </div>
            )}

            {accounts.length === 0 && !loadFailed.accounts && (
              <div className="px-3 py-4 text-center">
                <p className="text-xs text-muted-foreground">
                  Sin cuentas configuradas
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 rounded-full text-xs"
                  onClick={() => { setEditing(undefined); setShowNewAccount(true); }}
                >
                  Agregar cuenta
                </Button>
              </div>
            )}

            {accounts.map((acc) => (
              <div key={acc.id}>
                <button
                  onClick={() => setSelectedAccount(acc.id)}
                  aria-current={selectedAccount === acc.id ? "page" : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-sm transition-colors hover:bg-hover ${selectedAccount === acc.id ? "bg-primary-tint font-medium text-primary-text" : "text-foreground"}`}
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-tint text-[11px] font-bold text-primary-text">
                    {getInitials(acc.email)}
                  </div>
                  <span className="truncate">{acc.label ?? acc.email.split("@")[0]}</span>
                  <Badge variant={acc.enabled ? "success" : "secondary"} className="ml-auto shrink-0 text-[9px]">
                    {acc.enabled ? "On" : "Off"}
                  </Badge>
                </button>
                {settingsOnly && (
                  <div className="flex gap-1 px-3 pb-2">
                    <Button variant="ghost" size="sm" className="h-6 text-[10px]" onClick={() => { setEditing(acc); setShowNewAccount(true); }}>Editar</Button>
                    <Button variant="ghost" size="sm" className="h-6 text-[10px]" disabled={!!testing} onClick={async () => {
                      setTesting(acc.id); setError(""); setSuccess("");
                      const res = await fetch(`/api/email/accounts/${acc.id}/test`, { method: "POST" }).catch(() => null);
                      const data = await res?.json().catch(() => null) as { message?: string; error?: { message?: string } } | null;
                      if (res?.ok) setSuccess(data?.message ?? "Conexión IMAP/SMTP verificada.");
                      else setError(data?.error?.message ?? "Falló la conexión IMAP/SMTP.");
                      setTesting(null);
                    }}>{testing === acc.id ? "Probando..." : "Probar"}</Button>
                    <Button variant="ghost" size="sm" className="h-6 text-[10px]" onClick={async () => {
                      const res = await fetch(`/api/email/accounts/${acc.id}`, {
                        method: "PATCH",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ enabled: !acc.enabled }),
                      }).catch(() => null);
                      if (res?.ok) void refetchAccounts(); else setError("No se pudo cambiar el estado de la cuenta");
                    }}>{acc.enabled ? "Apagar" : "Encender"}</Button>
                    <Button variant="ghost" size="sm" className="h-6 text-[10px] text-destructive" onClick={async () => {
                      const res = await fetch(`/api/email/accounts/${acc.id}`, { method: "DELETE" }).catch(() => null);
                      if (res?.ok) void refetchAccounts(); else setError("No se pudo eliminar");
                    }}>Eliminar</Button>
                  </div>
                )}
              </div>
            ))}
          </nav>
        </aside>

        {/* ═══ MAIN CONTENT ═══ */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {error && (
            <div role="alert" className="mx-4 mt-3 flex items-start justify-between gap-2 rounded-lg border border-danger-soft bg-danger-tint px-4 py-2 text-sm text-danger-text">
              <span>{error}</span>
              <button onClick={() => setError("")} aria-label="Cerrar aviso" className="rounded p-0.5 hover:bg-hover"><X className="inline h-3 w-3" /></button>
            </div>
          )}
          {success && (
            <div role="status" className="mx-4 mt-3 flex items-start justify-between gap-2 rounded-lg border border-success-soft bg-success-tint px-4 py-2 text-sm text-success-text">
              <span>{success}</span>
              <button onClick={() => setSuccess("")} aria-label="Cerrar aviso" className="rounded p-0.5 hover:bg-hover"><X className="inline h-3 w-3" /></button>
            </div>
          )}

          {settingsOnly && (
            <div className="p-4 text-sm text-muted-foreground">
              Configura tus cuentas IMAP/SMTP. Consulta y responde en{" "}
              <Link className="font-medium text-primary-text underline hover:text-primary-hover" href="/inbox?channel=email">Bandeja → Buzon</Link>.
            </div>
          )}

          {/* ═══ MESSAGE LIST ═══ */}
          {!settingsOnly && selectedAccount && !selectedMessage && (
            <div className="flex flex-1 flex-col overflow-hidden">
              {/* Toolbar */}
              <div className="flex items-center gap-2 border-b px-4 py-2">
                <div className="flex items-center gap-1">
                  <input type="checkbox" className="h-4 w-4 accent-primary" />
                  <Button variant="ghost" size="icon" className="h-8 w-8">
                    <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} onClick={handleSync} />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8"><MoreHorizontal className="h-4 w-4" /></Button>
                </div>
                <div className="ml-auto flex items-center gap-1">
                  <select
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    className="ui-control h-8 w-auto rounded-full px-3 py-1 text-xs text-muted-foreground"
                  >
                    <option value="all">Todos</option>
                    <option value="unread">No leidos</option>
                  </select>
                </div>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto">
                {filteredThreads.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                    <div className="flex h-20 w-20 items-center justify-center rounded-full bg-panel">
                      <Mail className="h-10 w-10 text-text-4" />
                    </div>
                    <p className="text-sm font-medium text-muted-foreground">
                      {messages.length === 0
                        ? loadFailed.messages
                          ? "No se pudo leer la bandeja"
                          : "No hay mensajes"
                        : "Sin resultados"}
                    </p>
                    <p className="max-w-xs text-xs text-text-3">
                      {messages.length === 0
                        ? loadFailed.messages
                          ? "Los correos no llegaron a la pantalla; puede que sí estén. Reintenta o presiona sincronizar."
                          : "Presiona sincronizar para obtener correos de tu bandeja."
                        : "No hay correos que coincidan con tu busqueda."}
                    </p>
                    {messages.length === 0 && loadFailed.messages && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="rounded-full text-xs"
                        onClick={() => { if (selectedAccount) void refetchMessages(selectedAccount); }}
                      >
                        Reintentar
                      </Button>
                    )}
                  </div>
                ) : (
                  filteredThreads.map((thread) => {
                    const msg = thread.latest;
                    const correspondent = thread.messages.find((message) => message.direction === "inbound")?.from ?? msg.from;
                    return (
                    <button
                      key={thread.id}
                      onClick={() => handleSelectMessage(msg.id)}
                      className={`flex w-full items-start gap-3 border-b border-transparent px-4 py-3 text-left transition-colors hover:bg-hover ${thread.unread ? "bg-primary-tint" : ""}`}
                    >
                      {/* Checkbox */}
                      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-primary" onClick={(e) => e.stopPropagation()} />

                      {/* Star */}
                      <button className="mt-0.5 shrink-0 rounded text-border-strong hover:text-warning" onClick={(e) => e.stopPropagation()} aria-label="Destacar correo">
                        <Star className="h-4 w-4" />
                      </button>

                      {/* Avatar */}
                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                        style={getAvatarStyle(correspondent)}
                      >
                        {getInitials(correspondent)}
                      </div>

                      {/* Content */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className={`truncate text-sm ${thread.unread ? "font-semibold" : "font-medium"}`}>
                            {correspondent.replace(/["<>]/g, "").split("@")[0]}
                          </span>
                          {thread.messages.length > 1 && <Badge variant="secondary" className="shrink-0 text-[10px]">{thread.messages.length}</Badge>}
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {formatTime(msg.createdAt)}
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className={`truncate text-sm ${thread.unread ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                            {msg.subject}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-text-3">
                          {msg.direction === "outbound" ? "Tú: " : ""}{getPreview(msg.bodyText)}
                        </p>
                      </div>

                      {/* Unread dot */}
                      {thread.unread && (
                        <div className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-primary" />
                      )}
                    </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ═══ MESSAGE DETAIL ═══ */}
          {!settingsOnly && selectedMessage && selectedMsg && (
            <div className="flex flex-1 flex-col overflow-hidden">
              {/* Detail header */}
              <div className="flex items-center gap-2 border-b px-4 py-3">
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={handleBack}>
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-base font-semibold">{selectedThread?.latest.subject ?? selectedMsg.subject}</h2>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Responder" title="Responder" onClick={handleOpenReply}>
                    <Reply className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8">
                    <Archive className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleDeleteMessage}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {/* Conversación agrupada por In-Reply-To / References. */}
              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
                {selectedThreadMessages.map((message) => {
                  const outbound = message.direction === "outbound";
                  return (
                    <article key={message.id} className={`max-w-[92%] rounded-xl border p-3 sm:max-w-[82%] ${outbound ? "ml-auto border-bubble-out-border bg-bubble-out" : "mr-auto border-bubble-in-border bg-bubble-in"}`}>
                      <header className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
                        <span className="font-semibold">{outbound ? "Tú" : message.from}</span>
                        <time className="text-muted-foreground">{new Date(message.createdAt).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
                      </header>
                      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{message.bodyText || "(sin contenido de texto)"}</p>
                      {message.to.value.length > 0 && (
                        <p className="mt-2 text-[11px] text-muted-foreground">Para: {message.to.value.map((recipient) => recipient.address).join(", ")}</p>
                      )}
                    </article>
                  );
                })}
              </div>

              {/* Respuesta en línea dentro del hilo, como el compositor de chat. */}
              {showReply ? (
                <form onSubmit={handleSendReply} className="border-t bg-background px-4 py-3 sm:px-6">
                  <div className="mb-2 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">Responder a {replyTo}</p>
                      <p className="truncate text-xs text-muted-foreground">{replySubject}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button type="button" onClick={() => setReplyOptionsOpen((open) => !open)} className="rounded text-xs text-primary-text hover:underline">
                        {replyOptionsOpen ? "Ocultar campos" : "Editar para/asunto"}
                      </button>
                      <button type="button" aria-label="Cerrar respuesta" onClick={() => setShowReply(false)} className="rounded p-1 text-muted-foreground hover:bg-hover hover:text-foreground">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {replyOptionsOpen && (
                    <div className="mb-2 grid gap-2 sm:grid-cols-2">
                      <label className="space-y-1 text-xs text-muted-foreground">Para
                        <Input type="email" required value={replyTo} onChange={(e) => setReplyTo(e.target.value)} />
                      </label>
                      <label className="space-y-1 text-xs text-muted-foreground">Asunto
                        <Input required value={replySubject} onChange={(e) => setReplySubject(e.target.value)} />
                      </label>
                    </div>
                  )}

                  <textarea
                    ref={replyTextareaRef}
                    required
                    rows={3}
                    placeholder="Escribe una respuesta… (Enter envía · Shift+Enter nueva línea)"
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                    className="ui-control h-auto max-h-40 min-h-[72px] resize-y placeholder:text-text-3"
                  />

                  {attachments.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {attachments.map((attachment, index) => (
                        <li key={`${attachment.filename}-${index}`} className="flex max-w-full items-center gap-2 rounded-full bg-subtle px-3 py-1 text-xs text-text-2">
                          <Paperclip className="h-3 w-3 shrink-0" />
                          <span className="truncate">{attachment.filename}</span>
                          <button type="button" aria-label={`Quitar ${attachment.filename}`} onClick={() => removeAttachment(index)} className="rounded p-0.5 hover:bg-hover hover:text-danger-text"><X className="h-3 w-3" /></button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-2 flex items-center justify-between">
                    <div>
                      <input ref={fileInputRef} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg" multiple className="hidden" onChange={(e) => void handleFileChange(e)} />
                      <Button type="button" variant="ghost" size="icon" aria-label="Adjuntar archivo" onClick={() => fileInputRef.current?.click()}>
                        <Paperclip className="h-4 w-4" />
                      </Button>
                    </div>
                    <Button type="submit" disabled={sending || !replyBody.trim()} className="rounded-full px-5">
                      <Send className="mr-2 h-4 w-4" /> {sending ? "Enviando…" : "Enviar"}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="border-t px-4 py-3 sm:px-6">
                  <button
                    onClick={handleOpenReply}
                    className="w-full rounded-lg border border-border bg-subtle px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                  >
                    Responder a {replyRecipient || selectedMsg.from}…
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ═══ EMPTY STATE ═══ */}
          {!settingsOnly && !selectedAccount && (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
              <div className="flex h-24 w-24 items-center justify-center rounded-full bg-panel">
                <Mail className="h-12 w-12 text-text-4" />
              </div>
              <div>
                <p className="text-lg font-medium text-foreground">Selecciona una cuenta</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Elige una cuenta de la izquierda para ver tus correos
                </p>
              </div>
            </div>
          )}
        </main>
      </div>

      {showNewAccount && (
        <NewAccountDialog
          key={editing?.id ?? "new"}
          initial={editing}
          open={showNewAccount}
          onClose={() => setShowNewAccount(false)}
          onCreated={() => { setShowNewAccount(false); void refetchAccounts(); }}
        />
      )}

      {/* ═══ COMPOSE MODAL ═══ */}
      {showCompose && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
          <button aria-label="Cerrar" onClick={() => setShowCompose(false)} className="absolute inset-0 bg-overlay" />
          <div className="relative z-10 max-h-[85dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-pop sm:rounded-2xl">
            <div className="flex items-center justify-between border-b px-5 py-3">
              <h2 className="text-sm font-semibold">Nuevo mensaje</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowCompose(false)} aria-label="Cerrar" className="h-8 w-8">
                <X className="h-5 w-5" />
              </Button>
            </div>
            <form onSubmit={handleSendCompose} className="flex flex-col">
              <div className="flex items-center gap-2 border-b px-5 py-2.5">
                <Label className="w-12 text-xs text-muted-foreground">Para</Label>
                <Input
                  type="email"
                  required
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  placeholder="correo@ejemplo.com"
                  className="border-0 bg-transparent p-0 text-sm shadow-none focus-visible:ring-0"
                />
              </div>
              <div className="flex items-center gap-2 border-b px-5 py-2.5">
                <Label className="w-12 text-xs text-muted-foreground">Asunto</Label>
                <Input
                  required
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Asunto del correo"
                  className="border-0 bg-transparent p-0 text-sm shadow-none focus-visible:ring-0"
                />
              </div>
              <textarea
                required
                rows={10}
                placeholder="Escribe tu mensaje..."
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                className="ui-control h-auto min-h-[200px] resize-none border-0 bg-transparent px-5 py-3 text-sm shadow-none placeholder:text-text-3 focus-visible:ring-0"
              />
              {attachments.length > 0 && (
                <div className="border-t px-5 py-2">
                  <ul className="space-y-1">
                    {attachments.map((a, i) => (
                      <li key={i} className="flex items-center gap-2 rounded-md bg-subtle px-3 py-1.5 text-xs text-text-2">
                        <Paperclip className="h-3 w-3 shrink-0" />
                        <span className="flex-1 truncate">{a.filename}</span>
                        <button type="button" onClick={() => removeAttachment(i)} aria-label={`Quitar ${a.filename}`} className="rounded p-1 hover:bg-hover hover:text-danger-text">
                          <X className="h-3 w-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3">
                <div className="flex items-center gap-1">
                  <Button type="submit" disabled={sending || !selectedAccount} className="rounded-full px-6">
                    <Send className="mr-1.5 h-3.5 w-3.5" />
                    {sending ? "Enviando..." : "Enviar"}
                  </Button>
                  <input ref={fileInputRef} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg" multiple className="hidden" onChange={(e) => void handleFileChange(e)} />
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label="Adjuntar archivo" onClick={() => fileInputRef.current?.click()}>
                    <Paperclip className="h-4 w-4" />
                  </Button>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowCompose(false)} className="text-text-2 hover:text-foreground">
                  Descartar
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
