"use client";

import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/page-header";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  Bot,
  CheckCircle2,
  Database,
  GitBranch,
  MessageSquare,
  Search,
  Send,
  Sparkles,
  Workflow,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type ChatMessage = { role: "user" | "agent"; text: string; timestamp?: string };
type LabTab = "chat" | "flujo";

export function LabClient() {
  const [activeTab, setActiveTab] = useState<LabTab>("chat");
  const [aiConfigured, setAiConfigured] = useState(true);
  const [configChecked, setConfigChecked] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/lab/runs")
      .then(async (response) => response.ok ? response.json() as Promise<{ aiConfigured?: boolean }> : null)
      .then((data) => {
        if (active && data) setAiConfigured(data.aiConfigured === true);
      })
      .catch(() => undefined)
      .finally(() => { if (active) setConfigChecked(true); });
    return () => { active = false; };
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <PageHeader
        title="Laboratorio"
        description="Prueba cómo responde el agente y entiende su recorrido de trabajo."
        phoneExtras={false}
        actions={<Badge variant="secondary">Pruebas · no se envían mensajes reales</Badge>}
      >
        <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label="Vistas del laboratorio">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "chat"}
            onClick={() => setActiveTab("chat")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${activeTab === "chat" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"}`}
          >
            <MessageSquare className="mr-1 inline h-3.5 w-3.5" /> Chat de prueba
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "flujo"}
            onClick={() => setActiveTab("flujo")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${activeTab === "flujo" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"}`}
          >
            <Workflow className="mr-1 inline h-3.5 w-3.5" /> Recorrido del bot
          </button>
        </div>
      </PageHeader>

      {activeTab === "chat" ? (
        <LabChat aiConfigured={aiConfigured} configChecked={configChecked} />
      ) : (
        <WorkflowPanel />
      )}
    </div>
  );
}

/** Primeros mensajes habituales; tocar uno solo llena el campo, no lo envía. */
const LAB_EXAMPLES = ["Hola, ¿qué servicios ofrecen?", "¿Cuánto cuesta?", "Quiero agendar una cita"];

function WorkflowPanel() {
  const stages = [
    {
      number: "01",
      icon: <MessageSquare className="h-4 w-4" />,
      title: "Llega el mensaje",
      text: "Se identifica la conversación de prueba y se registra el mensaje entrante.",
      tone: "bg-info-tint text-info",
    },
    {
      number: "02",
      icon: <Search className="h-4 w-4" />,
      title: "Se reúne el contexto",
      text: "El agente consulta el perfil, el historial, el conocimiento y los datos disponibles del CRM.",
      tone: "bg-brand-tint text-brand-text",
    },
    {
      number: "03",
      icon: <Bot className="h-4 w-4" />,
      title: "El agente decide",
      text: "Prepara una respuesta o propone una acción tipada. El servidor valida los datos antes de ejecutarla.",
      tone: "bg-secondary text-text-2",
    },
    {
      number: "04",
      icon: <Zap className="h-4 w-4" />,
      title: "Se ejecuta la acción",
      text: "Solo se ejecuta la acción elegida; si no pasa las validaciones, se degrada a una respuesta segura.",
      tone: "bg-warning-tint text-warning-text",
    },
    {
      number: "05",
      icon: <Database className="h-4 w-4" />,
      title: "Se guarda el resultado",
      text: "Los cambios aplicables quedan registrados y la respuesta se añade al chat de prueba.",
      tone: "bg-success-tint text-success-text",
    },
  ];

  return (
    <div className="flex-1 space-y-5 p-4 sm:p-6">
      <div>
        <p className="kicker">Del mensaje a la acción</p>
        <h3 className="mt-1 text-lg font-semibold">Así recorre el bot cada conversación</h3>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Este mapa explica el orden de trabajo. Las acciones aparecen como capacidades del agente; no se ejecutan al abrir esta vista.
        </p>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.8fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Recorrido del turno</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="space-y-2">
              {stages.map((stage, index) => (
                <li key={stage.number}>
                  <div className="flex gap-3 rounded-lg border bg-card p-3">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${stage.tone}`}>{stage.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        <span className="font-mono text-[10px] text-muted-foreground">{stage.number}</span>
                        {stage.title}
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{stage.text}</span>
                    </span>
                    {index === stages.length - 1 && <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-success" />}
                  </div>
                  {index < stages.length - 1 && <ArrowDown className="mx-auto my-1 h-4 w-4 text-text-3" aria-hidden />}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm"><GitBranch className="h-4 w-4" /> Acciones que puede realizar</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <ActionRow title="Actualizar datos del prospecto" detail="Registrar notas o completar su ficha." />
            <ActionRow title="Mover en el pipeline" detail="Cambiarlo a una etapa válida del CRM." />
            <ActionRow title="Enviar mensaje" detail="Responder en la conversación del chat." />
            <ActionRow title="Buscar o compartir inventario" detail="Consultar productos y enviar fichas." />
            <ActionRow title="Crear cotización" detail="Preparar una cotización con productos y cantidades." />
            <ActionRow title="Agendar o escalar" detail="Ofrecer horarios, reservar o pasar el caso al equipo." />
            <p className="mt-3 rounded-md bg-subtle p-2.5 text-[11px] leading-relaxed text-muted-foreground">
              Una acción no se dispara por aparecer en el mensaje: el modelo la selecciona y el servidor valida permisos, etapas, inventario y disponibilidad.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ActionRow({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md border px-3 py-2">
      <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
      <span><span className="block text-xs font-medium">{title}</span><span className="block text-[11px] text-muted-foreground">{detail}</span></span>
    </div>
  );
}

function LabChat({ aiConfigured, configChecked }: { aiConfigured: boolean; configChecked: boolean }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  async function send() {
    const text = input.trim();
    if (!text || sending) return;
    setInput("");
    setSending(true);
    setError(null);
    setMessages((prev) => [...prev, { role: "user", text }]);

    const res = await fetch("/api/lab/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: text, conversationId: conversationId ?? undefined }),
    }).catch(() => null);
    setSending(false);

    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "Error al enviar. Revisa la conexión e intenta de nuevo.");
      setMessages((prev) => [...prev, { role: "agent", text: "No pude completar este turno." }]);
      return;
    }

    const data = (await res.json()) as { conversationId: string; messages: ChatMessage[] };
    setConversationId(data.conversationId);
    setMessages(data.messages.map((message) => ({
      role: message.role,
      text: message.text,
      timestamp: message.timestamp,
    })));
  }

  function newChat() {
    setMessages([]);
    setConversationId(null);
    setError(null);
  }

  if (!configChecked) {
    return <div className="grid flex-1 place-items-center p-8 text-sm text-muted-foreground">Comprobando configuración del agente…</div>;
  }

  if (!aiConfigured) {
    return (
      <div className="m-6 rounded-lg border border-brand-soft bg-brand-tint p-8 text-center">
        <Sparkles className="mx-auto mb-2 h-8 w-8 text-primary" />
        <p className="font-medium">Configura tu proveedor de IA para usar el chat</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          Guarda la clave de IA en <Link href="/settings/agent" className="font-medium text-foreground underline underline-offset-4">Ajustes · Agente</Link> y vuelve aquí.
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-[420px] flex-1 flex-col p-4 sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Prueba mensajes y respuestas. Si necesitas revisar qué puede hacer el bot, abre la pestaña «Recorrido del bot».
        </p>
        <Button size="sm" variant="outline" onClick={newChat}>Nueva conversación</Button>
      </div>
      <div ref={scrollRef} className="mb-3 min-h-[260px] flex-1 overflow-y-auto rounded-lg border bg-background p-4" aria-live="polite">
        {messages.length === 0 && (
          <EmptyState
            icon={MessageSquare}
            title="Escríbele como si fueras un cliente"
            description="Elige un ejemplo para llenar el mensaje o redacta el tuyo."
            action={LAB_EXAMPLES.map((example) => (
              <button key={example} type="button" onClick={() => setInput(example)} className="min-h-9 rounded-full border bg-card px-3 text-[13px] text-foreground transition-colors hover:border-border-strong hover:bg-secondary">
                {example}
              </button>
            ))}
          />
        )}
        <div className="space-y-3">
          {messages.map((message, index) => (
            <div key={`${index}-${message.role}`} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${message.role === "user" ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground"}`}>
                {message.text}
                {message.timestamp && <time className="mt-1 block text-[10px] opacity-70">{new Date(message.timestamp).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}</time>}
              </div>
            </div>
          ))}
          {sending && <div className="text-sm text-muted-foreground">El agente está procesando el turno…</div>}
        </div>
      </div>
      {error && <p role="alert" className="mb-2 text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
          placeholder="Escribe tu pregunta…"
          disabled={sending}
          aria-label="Mensaje de prueba"
        />
        <Button onClick={() => void send()} disabled={sending || !input.trim()} aria-label="Enviar mensaje de prueba">
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
