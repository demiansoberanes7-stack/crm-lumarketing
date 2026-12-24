"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, Plus, Trash2, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadError } from "@/components/load-error";
import { cn } from "@/lib/utils";
import { confirmAction } from "@/components/ui/confirm";

interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
}

interface Message {
  id: string;
  role: string;
  content: string;
  sources?: { key: string; label: string; status: "available" | "empty" | "unavailable"; asOf: string }[];
}

const SUGGESTIONS = [
  "¿Cuántos leads tengo esta semana?",
  "¿De qué me escribe la gente?",
  "¿Cuánto dinero he cobrado este mes?",
  "¿Qué tareas tengo vencidas?",
  "¿Cuántas cotizaciones están pendientes?",
];

export function CopilotClient() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [mobileList, setMobileList] = useState(true);
  const [conversationsFailed, setConversationsFailed] = useState(false);
  const [messagesFailed, setMessagesFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    const res = await fetch("/api/copilot/conversations").catch(() => null);
    const data = res?.ok
      ? ((await res.json().catch(() => null)) as { conversations?: Conversation[] } | null)
      : null;
    if (!data || !Array.isArray(data.conversations)) {
      // Un 500 se pintaba como «Aún no tienes conversaciones»: el historial del
      // copiloto seguía intacto, lo que no llegó fue la lista.
      setConversationsFailed(true);
      return;
    }
    setConversations(data.conversations);
    setConversationsFailed(false);
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  async function loadMessages(id: string) {
    setActiveId(id);
    setMobileList(false);
    // Se limpia antes de leer: si la lectura falla, el hilo de la conversación
    // anterior no debe quedarse publicado como si fuera el nuevo.
    setMessages([]);
    setMessagesFailed(false);
    const res = await fetch(`/api/copilot/conversations/${id}`).catch(() => null);
    const data = res?.ok
      ? ((await res.json().catch(() => null)) as { messages?: Message[] } | null)
      : null;
    if (!data || !Array.isArray(data.messages)) {
      setMessagesFailed(true);
      return;
    }
    setMessages(data.messages);
  }

  async function newConversation() {
    setActiveId(null);
    setMessages([]);
    setMessagesFailed(false);
    setMobileList(false);
  }

  async function deleteConversation(id: string) {
    if (!(await confirmAction({ title: "¿Eliminar esta conversación?", description: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    await fetch(`/api/copilot/conversations/${id}`, { method: "DELETE" }).catch(() => null);
    void loadConversations();
    if (activeId === id) {
      setActiveId(null);
      setMessages([]);
      setMessagesFailed(false);
    }
  }

  async function send(text?: string) {
    const msg = (text ?? input).trim();
    if (!msg || sending) return;
    setInput("");
    setSending(true);

    const userId = `tmp-${Date.now()}`;
    const answerId = `stream-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: userId, role: "user", content: msg },
      { id: answerId, role: "assistant", content: "" },
    ]);

    const appendAnswer = (delta: string, sources?: Message["sources"]) => {
      setMessages((prev) => prev.map((entry) =>
        entry.id === answerId
          ? { ...entry, content: entry.content + delta, ...(sources ? { sources } : {}) }
          : entry
      ));
    };
    const markAnswer = (content: string, sources?: Message["sources"]) => {
      setMessages((prev) => prev.map((entry) =>
        entry.id === answerId
          ? { ...entry, content, ...(sources ? { sources } : {}) }
          : entry
      ));
    };
    const attachConversation = (conversationId?: string) => {
      if (conversationId && !activeId) {
        setActiveId(conversationId);
        void loadConversations();
      }
    };

    try {
      const res = await fetch("/api/copilot/chat/stream", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ message: msg, conversationId: activeId ?? undefined }),
      });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        await sendLegacy(msg, answerId, data?.error?.message);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedAny = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const event of events) {
          let name = "message";
          let payload = "";
          for (const line of event.split("\n")) {
            if (line.startsWith("event:")) name = line.slice(6).trim();
            if (line.startsWith("data:")) payload += line.slice(5).trim();
          }
          if (!payload) continue;
          const data = JSON.parse(payload) as {
            text?: string;
            message?: string;
            conversationId?: string;
            sources?: Message["sources"];
          };
          if (name === "meta") attachConversation(data.conversationId);
          if (name === "delta" && data.text) {
            receivedAny = true;
            appendAnswer(data.text, data.sources);
          }
          if (name === "error") markAnswer(data.message ?? "Error al procesar", data.sources);
          if (name === "done") attachConversation(data.conversationId);
        }
      }
      if (!receivedAny) {
        setMessages((prev) => prev.map((entry) =>
          entry.id === answerId && !entry.content
            ? { ...entry, content: "El modelo terminó sin devolver contenido." }
            : entry
        ));
      }
    } catch {
      await sendLegacy(msg, answerId);
    } finally {
      setSending(false);
    }
  }

  async function sendLegacy(msg: string, answerId: string, fallbackError?: string) {
    try {
      const res = await fetch("/api/copilot/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: msg, conversationId: activeId ?? undefined }),
      });
      const data = (await res.json()) as { conversationId: string; response: string; sources?: Message["sources"]; error?: { message: string } };
      if (!res.ok) throw new Error(data.error?.message ?? fallbackError ?? "Error al procesar");
      setMessages((prev) => prev.map((entry) =>
        entry.id === answerId ? { ...entry, content: data.response, sources: data.sources } : entry
      ));
      attachLegacyConversation(data.conversationId);
    } catch (error) {
      markLegacyError(answerId, error instanceof Error ? error.message : fallbackError ?? "Error de conexión");
    }
  }

  function attachLegacyConversation(conversationId?: string) {
    if (conversationId && !activeId) {
      setActiveId(conversationId);
      void loadConversations();
    }
  }

  function markLegacyError(answerId: string, message: string) {
    setMessages((prev) => prev.map((entry) => entry.id === answerId ? { ...entry, content: message } : entry));
  }

  return (
    <div className="flex h-full min-h-0">
      {/* Sidebar de conversaciones */}
      <aside
        className={cn(
          "flex w-full shrink-0 flex-col border-r bg-card md:w-[280px]",
          !mobileList && "hidden md:flex"
        )}
      >
        <div className="border-b p-3">
          <Button size="sm" className="w-full" onClick={() => void newConversation()}>
            <Plus className="mr-1.5 h-4 w-4" />
            Nueva conversación
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {conversations.length === 0 ? (
            conversationsFailed ? (
              <p className="px-3 py-4 text-center text-xs text-destructive">
                No se pudieron leer tus conversaciones del Copiloto.{" "}
                <button
                  type="button"
                  className="font-medium underline"
                  onClick={() => void loadConversations()}
                >
                  Reintentar
                </button>
              </p>
            ) : (
              <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                Aún no tienes conversaciones.
              </p>
            )
          ) : (
            <ul className="space-y-1">
              {conversations.map((c) => (
                <li
                  key={c.id}
                  className={cn(
                    "group flex items-center gap-2 rounded-md px-3 py-2.5 text-sm cursor-pointer transition-colors",
                    activeId === c.id ? "bg-accent font-medium" : "hover:bg-accent/50"
                  )}
                  onClick={() => void loadMessages(c.id)}
                >
                  <MessageCircle className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  <button
                    onClick={(e) => { e.stopPropagation(); void deleteConversation(c.id); }}
                    className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity"
                    aria-label="Eliminar"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {/* Panel de chat */}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              className="md:hidden rounded p-1 text-muted-foreground"
              onClick={() => setMobileList(true)}
              aria-label="Volver a conversaciones"
            >
              ←
            </button>
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10">
              <Sparkles className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h2 className="text-sm font-bold">Copiloto</h2>
              <p className="text-[11px] text-muted-foreground">Consulta de datos autorizados del espacio de trabajo</p>
            </div>
          </div>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6">
          {activeId && messagesFailed ? (
            <LoadError
              message="No se pudo cargar esta conversación."
              detail="Ver la bienvenida no significa que el historial esté vacío: la lectura falló. Reintenta antes de volver a preguntar lo mismo."
              onRetry={() => void loadMessages(activeId)}
            />
          ) : messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full border">
                <Sparkles className="h-6 w-6 text-muted-foreground" />
              </div>
              <div>
                <p className="text-lg font-semibold">Hola, soy tu Copiloto</p>
                <p className="max-w-md text-sm text-muted-foreground">
                  Pregúntame por tus leads, conversaciones, citas y métricas. Reviso tus datos reales antes de responderte.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => void send(s)}
                    className="rounded-full border px-3 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-2xl space-y-4">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={cn(
                    "flex",
                    m.role === "user" ? "justify-end" : "justify-start"
                  )}
                >
                  <div
                    className={cn(
                      "max-w-[80%] rounded-2xl px-4 py-2.5 text-sm",
                      m.role === "user"
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted"
                    )}
                  >
                    <p className="whitespace-pre-wrap">{m.content}</p>
                    {m.role === "assistant" && m.sources && m.sources.length > 0 && (
                      <p className="mt-2 border-t border-current/10 pt-1.5 text-[10px] opacity-70">
                        Fuentes: {m.sources.map((source) => `${source.label} (${source.status === "available" ? "consultada" : source.status === "empty" ? "sin registros" : "no disponible"})`).join(" · ")}
                      </p>
                    )}
                  </div>
                </div>
              ))}
              {sending && (
                <div className="flex justify-start">
                  <div className="rounded-2xl bg-muted px-4 py-2.5">
                    <span className="animate-pulse text-sm text-muted-foreground">asistente está escribiendo…</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="border-t p-3">
          <form
            onSubmit={(e) => { e.preventDefault(); void send(); }}
            className="mx-auto flex max-w-2xl items-center gap-2"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Escribe tu pregunta…"
              disabled={sending}
              className="flex-1"
            />
            <Button type="submit" size="icon" disabled={sending || !input.trim()} aria-label="Enviar">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </section>
    </div>
  );
}
