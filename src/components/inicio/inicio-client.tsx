"use client";

import { TypingBubble } from "@/components/effects/parts";
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { BookOpen, MessageCircle, Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadError } from "@/components/load-error";
import { cn } from "@/lib/utils";
import { confirmAction } from "@/components/ui/confirm";
import { KnowledgeDialog } from "@/components/inicio/knowledge-dialog";
import { PendingList } from "@/components/inicio/pending-list";
import { ProposalCard } from "@/components/inicio/proposal-card";
import type { Proposal } from "@/lib/assistant/capabilities";

type Mode = "preguntar" | "crear" | "analizar" | "actuar";

/** Con la hora de quien mira: la del servidor está en UTC y saludaba de noche a mediodía. */
export function greetingFor(hour: number): string {
  return hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
}

/** Una nota se escribe sobre un cliente que ya existe: es un cambio, no un alta. */
const NOTE_ORDER = /^(?:agr[eé]ga(?:r|le)?|añad(?:e|ir)|añádele|crea|crear|pon|poner|nueva)\s+(?:(?:una|la|esta)\s+)?(?:nueva\s+)?nota\b/;

export function detectMode(text: string): Mode {
  const value = text.trim().toLowerCase();
  if (NOTE_ORDER.test(value)) return "actuar";
  if (/\b(mueve|mover|muevelo|cambia|cambiar|actualiza|actualizar|ponle|marca|anota|agregar nota|manda|mandale|envia|envía|enviale|envíale|dile|escribe|responde|contesta|cotiza|cótiza|cotizar|cotizaci[oó]n)\b/.test(value)) return "actuar";
  if (/^(crea|crear|agrega|agregar|nuevo|nueva)\b/.test(value) || /\b(crear|crea)\s+(contacto|cliente|lead|tarea|recordatorio)\b/.test(value)) return "crear";
  if (/^(analiza|analizar|resume|resumir|comparar)\b/.test(value) || /\b(análisis|analizar|analiza)\b/.test(value)) return "analizar";
  return "preguntar";
}

type Conversation = { id: string; title: string; updatedAt: string };
type Source = { key: string; label: string; status: "available" | "empty" | "unavailable" };
type Message = { id: string; role: "user" | "assistant"; content: string; sources?: Source[]; proposal?: Proposal };

/** Solo llenan el campo: nada se consulta ni se crea hasta pulsar Enviar. */
const SUGERENCIAS = ["¿Qué tareas vencen esta semana?", "¿Qué clientes llevan más tiempo sin respuesta?", "Crear una tarea nueva"];

export function InicioClient({ displayName, canTeach = false }: { displayName: string; /** Administración: puede cargar documentos para la IA. */ canTeach?: boolean }) {
  const [teaching, setTeaching] = useState(false);
  const [greeting, setGreeting] = useState("Hola");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [messagesFailed, setMessagesFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadConversations = useCallback(async () => {
    const res = await fetch("/api/copilot/conversations").catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { conversations?: Conversation[] } | null) : null;
    if (!data || !Array.isArray(data.conversations)) { setListFailed(true); return; }
    setConversations(data.conversations);
    setListFailed(false);
  }, []);

  useEffect(() => { setGreeting(greetingFor(new Date().getHours())); }, []);
  useEffect(() => { void loadConversations(); }, [loadConversations]);
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages]);

  async function loadMessages(id: string) {
    setActiveId(id);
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
  }

  async function createConversation() {
    const res = await fetch("/api/copilot/conversations", { method: "POST" }).catch(() => null);
    const data = await res?.json().catch(() => null) as { conversation?: Conversation } | null;
    if (!res?.ok || !data?.conversation) { setListFailed(true); return; }
    await loadConversations();
    await loadMessages(data.conversation.id);
  }

  async function removeConversation(id: string) {
    if (!(await confirmAction({ title: "¿Eliminar esta conversación?", description: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    await fetch(`/api/copilot/conversations/${id}`, { method: "DELETE" }).catch(() => null);
    if (activeId === id) newConversation();
    void loadConversations();
  }

  async function send() {
    const value = input.trim();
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
        proposal?: Proposal;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setMessages((prev) => [...prev, { id: `err-${Date.now()}`, role: "assistant", content: data?.error?.message ?? "No pude procesar la solicitud." }]);
        return;
      }
      setMessages((prev) => [...prev, { id: `resp-${Date.now()}`, role: "assistant", content: data?.response ?? "Listo.", sources: data?.sources, proposal: data?.proposal }]);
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
      {teaching && <KnowledgeDialog onClose={() => setTeaching(false)} />}
      <header className="border-b px-4 py-3 sm:px-6 sm:py-4">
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
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void newConversation()}>
              <Plus className="mr-1 h-4 w-4" /> Nueva conversación
            </Button>
            {canTeach && (
              <Button size="sm" variant="outline" onClick={() => setTeaching(true)}>
                <BookOpen className="mr-1 h-4 w-4" /> Conocimiento
              </Button>
            )}
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[260px] shrink-0 flex-col border-r bg-card md:flex">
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
                      <button type="button" aria-label={`Eliminar ${item.title}`} className="text-text-3 md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100 hover:text-destructive" onClick={() => void removeConversation(item.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6">
            {activeId && messagesFailed ? (
              <LoadError
                message="No se pudo cargar la conversación."
                detail="El historial sigue guardado; reintenta antes de volver a preguntar lo mismo."
                onRetry={() => void loadMessages(activeId)}
              />
            ) : messages.length === 0 ? (
              <div className="flex min-h-full flex-col items-center justify-center text-center">
                <PendingList />
                <p className="text-lg font-semibold">¿En qué estás pensando hoy?</p>
                <div className="mt-4 flex max-w-xl flex-wrap justify-center gap-2">
                  {SUGERENCIAS.map((texto) => (
                    <button key={texto} type="button" onClick={() => { setInput(texto); inputRef.current?.focus(); }} className="min-h-9 rounded-full border bg-card px-3 text-[13px] text-text-2 transition-colors hover:border-border-strong hover:text-foreground">
                      {texto}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-4">
                {messages.map((item) => item.proposal ? <ProposalCard key={item.id} initial={item.proposal} /> : (
                  <div key={item.id} className={cn("flex", item.role === "user" ? "justify-end" : "justify-start")}>
                    <div className={cn("max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm", item.role === "user" ? "bg-brand text-brand-fg" : "bg-muted")}>
                      <p>{item.content}</p>
                    </div>
                  </div>
                ))}
                {sending && <TypingBubble label="El agente está escribiendo…" />}
              </div>
            )}
          </div>

          <div className="border-t p-3">
            <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="mx-auto flex max-w-3xl items-center gap-2">
              <Input ref={inputRef} aria-label="Mensaje para el agente" value={input} onChange={(event) => setInput(event.target.value)} disabled={sending} placeholder="Pregunta, crea o analiza…" className="flex-1" />
              <Button type="submit" size="icon" disabled={sending || !input.trim()} aria-label="Enviar"><Send className="h-4 w-4" /></Button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
