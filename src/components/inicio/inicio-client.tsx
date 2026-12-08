"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Hand, MessageCircle, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadError } from "@/components/load-error";
import { cn } from "@/lib/utils";

const MODES = [
  { id: "preguntar", label: "Preguntar", placeholder: "Pregúntame por tus leads, cobros o conversaciones…" },
  { id: "crear", label: "Crear", placeholder: "Ej. crear contacto Juan Pérez con teléfono 5215512345678" },
  { id: "analizar", label: "Analizar", placeholder: "Ej. analiza las ventas de este mes" },
] as const;

type Mode = (typeof MODES)[number]["id"];

const SUGGESTIONS: Record<Mode, string[]> = {
  preguntar: [
    "¿Cuántos leads tengo esta semana?",
    "¿De qué me escribe la gente?",
    "¿Cuánto he cobrado este mes?",
    "¿Qué tareas tengo vencidas?",
  ],
  crear: ["Crear contacto Juan Pérez", "Crear tarea llamar a proveedor", "Crear cliente María García"],
  analizar: ["Analizar ventas", "Analizar clientes", "Analizar proyectos"],
};

type Conversation = { id: string; title: string; updatedAt: string };
type Source = { key: string; label: string; status: "available" | "empty" | "unavailable" };
type Message = { id: string; role: "user" | "assistant"; content: string; sources?: Source[] };

export function InicioClient({ greeting, displayName }: { greeting: string; displayName: string }) {
  const [mode, setMode] = useState<Mode>("preguntar");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [mobileList, setMobileList] = useState(true);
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
      const isChat = mode === "preguntar";
      const endpoint = isChat ? "/api/copilot/chat" : "/api/inicio/command";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(isChat ? { message: value, conversationId: activeId ?? undefined } : { mode, message: value }),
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
      if (isChat && !activeId && data?.conversationId) {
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
            <Hand className="h-7 w-7 text-brand" strokeWidth={1.5} />
            <div>
              <h1 className="text-lg font-semibold">¡{greeting}, {displayName}!</h1>
              <p className="text-xs text-text-2">Tu agente para consultar, crear y analizar el negocio.</p>
            </div>
          </div>
          <Button size="sm" onClick={() => void newConversation()}>
            <Plus className="mr-1 h-4 w-4" /> Nueva conversación
          </Button>
        </div>
        <div className="mt-3 flex gap-6" role="tablist" aria-label="Modo del agente">
          {MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={mode === item.id}
              onClick={() => setMode(item.id)}
              className={cn("border-b-2 px-1 pb-2 text-sm font-medium", mode === item.id ? "border-brand text-foreground" : "border-transparent text-text-2")}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {mode === "preguntar" && (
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
                <p className="px-2 py-4 text-center text-xs text-text-3">Aún no hay conversaciones.</p>
              ) : (
                <ul className="space-y-1">
                  {conversations.map((item) => (
                    <li key={item.id} className={cn("group flex items-center gap-2 rounded-md px-2 py-2 text-sm", activeId === item.id ? "bg-accent font-medium" : "hover:bg-accent/50")}>
                      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => void loadMessages(item.id)}>
                        <MessageCircle className="h-4 w-4 shrink-0 text-text-3" />
                        <span className="truncate">{item.title}</span>
                      </button>
                      <button type="button" aria-label="Eliminar" className="opacity-0 group-hover:opacity-100 text-text-3 hover:text-destructive" onClick={() => void removeConversation(item.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        )}

        <section className="flex min-w-0 flex-1 flex-col">
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6">
            {activeId && messagesFailed ? (
              <LoadError
                message="No se pudo cargar la conversación."
                detail="El historial sigue guardado; reintenta antes de volver a preguntar lo mismo."
                onRetry={() => void loadMessages(activeId)}
              />
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full border">
                  <Sparkles className="h-6 w-6 text-muted-foreground" />
                </div>
                <div>
                  <p className="text-lg font-semibold">¿En qué estás pensando hoy?</p>
                  <p className="max-w-md text-sm text-text-2">Consulta datos reales, crea registros o analiza el negocio desde aquí.</p>
                </div>
                <div className="flex max-w-3xl flex-wrap justify-center gap-2">
                  {SUGGESTIONS[mode].map((item) => (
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
                      {item.role === "assistant" && item.sources && item.sources.length > 0 && (
                        <p className="mt-2 border-t border-current/10 pt-1.5 text-[10px] opacity-70">
                          Fuentes: {item.sources.map((source) => `${source.label} (${source.status === "available" ? "consultada" : source.status === "empty" ? "sin registros" : "no disponible"})`).join(" · ")}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
                {sending && <p className="text-sm text-text-3">El agente está escribiendo…</p>}
              </div>
            )}
          </div>

          <div className="border-t p-3">
            <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="mx-auto flex max-w-3xl items-center gap-2">
              <Input value={input} onChange={(event) => setInput(event.target.value)} disabled={sending} placeholder={MODES.find((item) => item.id === mode)!.placeholder} className="flex-1" />
              <Button type="submit" size="icon" disabled={sending || !input.trim()} aria-label="Enviar"><Send className="h-4 w-4" /></Button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
