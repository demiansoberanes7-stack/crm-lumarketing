"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { MessageCircle, Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadError } from "@/components/load-error";
import { cn } from "@/lib/utils";

type Mode = "preguntar" | "crear" | "analizar" | "actuar";

const SUGGESTIONS = [
  "¿Cuántos leads tengo esta semana?",
  "¿De qué me escribe la gente?",
  "Crear contacto Juan Pérez",
  "Analizar ventas de este mes",
  "¿Qué tareas tengo vencidas?",
];

function detectMode(text: string): Mode {
  const value = text.trim().toLowerCase();
  if (/\b(mueve|mover|muevelo|cambia|cambiar|actualiza|actualizar|ponle|marca|anota|agregar nota|manda|mandale|envia|envía|enviale|envíale|dile|escribe|responde|contesta|cotiza|cótiza|cotizar|cotizaci[oó]n)\b/.test(value)) return "actuar";
  if (/^(crea|crear|agrega|agregar|nuevo|nueva)\b/.test(value) || /\b(crear|crea)\s+(contacto|cliente|lead|tarea|recordatorio)\b/.test(value)) return "crear";
  if (/^(analiza|analizar|resume|resumir|comparar)\b/.test(value) || /\b(análisis|analizar|analiza)\b/.test(value)) return "analizar";
  return "preguntar";
}

type Conversation = { id: string; title: string; updatedAt: string };
type Source = { key: string; label: string; status: "available" | "empty" | "unavailable" };
type Message = { id: string; role: "user" | "assistant"; content: string; sources?: Source[] };

export function InicioClient({ greeting, displayName }: { greeting: string; displayName: string }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [mobileList, setMobileList] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [messagesFailed, setMessagesFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    const res = await fetch("/api/copilot/conversations").catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { conversations?: Conversation[] } | null) : null;
    if (!data || !Array.isArray(data.conversations)) { setListFailed(true); return; }
    setConversations(data.conversations);
    setListFailed(false);
  }, []);

  useEffect(() => { void loadConversations(); }, [loadConversations]);
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages]);

  async function loadMessages(id: string) {
    setActiveId(id);
    setMobileList(false);
    setMessages([]);
    setMessagesFailed(false);
    const res = await fetch(`/api/copilot/conversations/${id}`).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { messages?: Message[] } | null) : null;
    if (!data || !Array.isArray(data.messages)) { setMessagesFailed(true); return; }
    setMessages(data.messages);
  }

  function newConversation() {
    setActiveId(null);
    setMessages([]);
    setMessagesFailed(false);
    setMobileList(false);
  }

  async function createConversation() {
    const res = await fetch("/api/copilot/conversations", { method: "POST" }).catch(() => null);
    const data = await res?.json().catch(() => null) as { conversation?: Conversation } | null;
    if (!res?.ok || !data?.conversation) { setListFailed(true); return; }
    await loadConversations();
    await loadMessages(data.conversation.id);
  }

  async function removeConversation(id: string) {
    if (!confirm("¿Eliminar esta conversación?")) return;
    await fetch(`/api/copilot/conversations/${id}`, { method: "DELETE" }).catch(() => null);
    if (activeId === id) newConversation();
    void loadConversations();
  }

  async function send(text?: string) {
    const value = (text ?? input).trim();
    if (!value || sending) return;
    setInput("");
    setSending(true);
    setMessages((prev) => [...prev, { id: `tmp-${Date.now()}`, role: "user", content: value }]);

    try {
      const detected = detectMode(value);
      const isChat = detected === "preguntar";
      const endpoint = isChat ? "/api/copilot/chat" : "/api/inicio/command";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(isChat
          ? { message: value, conversationId: activeId ?? undefined }
          : { mode: detected, message: value, conversationId: activeId ?? undefined }),
      });
      const data = await res.json().catch(() => null) as {
        conversationId?: string;
        response?: string;
        sources?: Source[];
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setMessages((prev) => [...prev, { id: `err-${Date.now()}`, role: "assistant", content: data?.error?.message ?? "No pude procesar la solicitud." }]);
        return;
      }
      setMessages((prev) => [...prev, { id: `resp-${Date.now()}`, role: "assistant", content: data?.response ?? "Listo.", sources: data?.sources }]);
      if (!activeId && data?.conversationId) {
        setActiveId(data.conversationId);
        void loadConversations();
      }
    } catch {
      setMessages((prev) => [...prev, { id: `err-${Date.now()}`, role: "assistant", content: "Error de conexión." }]);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Image
              src="/brand/zorro-tech.png"
              alt=""
              width={32}
              height={32}
              className="h-8 w-8 shrink-0 rounded-[24%] object-cover"
            />
            <div>
              <h1 className="text-lg font-semibold">¡{greeting}, {displayName}!</h1>
              <p className="text-xs text-text-2">Tu agente para consultar, crear y analizar el negocio.</p>
            </div>
          </div>
          <Button size="sm" onClick={() => void newConversation()}>
            <Plus className="mr-1 h-4 w-4" /> Nueva conversación
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className={cn("flex w-full shrink-0 flex-col border-r bg-card md:w-[260px]", !mobileList && "hidden md:flex")}>
            <div className="border-b p-2">
              <Button size="sm" variant="outline" className="w-full md:hidden" onClick={() => setMobileList(false)}>Ver conversación</Button>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {listFailed ? (
                <p className="px-2 py-4 text-center text-xs text-destructive">
                  No se pudo leer el historial.{" "}
                  <button type="button" className="underline" onClick={() => void loadConversations()}>Reintentar</button>
                </p>
              ) : conversations.length === 0 ? (
                <div className="space-y-2 px-2 py-4 text-center">
                  <p className="text-xs text-text-3">Aún no hay conversaciones.</p>
                  <Button size="sm" variant="outline" className="w-full" onClick={() => void createConversation()}>Iniciar conversación</Button>
                </div>
              ) : (
                <ul className="space-y-1">
                  {conversations.map((item) => (
                    <li key={item.id} className={cn("group flex items-center gap-2 rounded-md px-2 py-2 text-sm", activeId === item.id ? "bg-accent font-medium" : "hover:bg-accent/50")}>
                      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => void loadMessages(item.id)}>
                        <MessageCircle className="h-4 w-4 shrink-0 text-text-3" />
                        <span className="truncate">{item.title}</span>
                      </button>
                      <button type="button" aria-label="Eliminar" className="text-text-3 md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100 hover:text-destructive" onClick={() => void removeConversation(item.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>

        <section className={cn("min-w-0 flex-1 flex-col md:flex", mobileList ? "hidden" : "flex")}>
          <div className="border-b p-2 md:hidden">
            <Button size="sm" variant="outline" className="w-full" onClick={() => setMobileList(true)}>Ver historial</Button>
          </div>
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6">
            {activeId && messagesFailed ? (
              <LoadError
                message="No se pudo cargar la conversación."
                detail="El historial sigue guardado; reintenta antes de volver a preguntar lo mismo."
                onRetry={() => void loadMessages(activeId)}
              />
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
                <div>
                  <p className="text-lg font-semibold">¿En qué estás pensando hoy?</p>
                  <p className="max-w-md text-sm text-text-2">Consulta datos reales, crea registros o analiza el negocio desde aquí.</p>
                </div>
                <div className="flex max-w-3xl flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((item) => (
                    <button key={item} type="button" onClick={() => void send(item)} className="rounded-full border px-3 py-1.5 text-xs text-text-2 hover:bg-accent hover:text-foreground">
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-4">
                {messages.map((item) => (
                  <div key={item.id} className={cn("flex", item.role === "user" ? "justify-end" : "justify-start")}>
                    <div className={cn("max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm", item.role === "user" ? "bg-brand text-brand-fg" : "bg-muted")}>
                      <p>{item.content}</p>
                    </div>
                  </div>
                ))}
                {sending && <p className="text-sm text-text-3">El agente está escribiendo…</p>}
              </div>
            )}
          </div>

          <div className="border-t p-3">
            <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="mx-auto flex max-w-3xl items-center gap-2">
              <Input value={input} onChange={(event) => setInput(event.target.value)} disabled={sending} placeholder="Pregunta, crea o analiza…" className="flex-1" />
              <Button type="submit" size="icon" disabled={sending || !input.trim()} aria-label="Enviar"><Send className="h-4 w-4" /></Button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
