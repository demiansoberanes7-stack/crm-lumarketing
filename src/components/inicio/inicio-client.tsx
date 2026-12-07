"use client";

import { useState } from "react";
import Link from "next/link";
import { Hand, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const MODES = [
  { id: "preguntar", label: "Preguntar", placeholder: "Haz una pregunta sobre tu negocio…" },
  { id: "crear", label: "Crear", placeholder: "Ej. crear contacto Juan Pérez con teléfono 5215512345678" },
  { id: "analizar", label: "Analizar", placeholder: "Ej. ¿cómo van las ventas este mes?" },
] as const;

type Mode = (typeof MODES)[number]["id"];

const SUGGESTIONS: Record<Mode, string[]> = {
  preguntar: ["¿Cómo va mi inventario?", "¿Qué leads necesitan seguimiento?", "¿Cuántas conversaciones hay hoy?"],
  crear: ["Crear contacto Juan Pérez", "Crear tarea llamar a proveedor", "Crear cliente María García"],
  analizar: ["Analizar ventas", "Analizar clientes", "Analizar proyectos"],
};

export function InicioClient({ greeting, displayName }: { greeting: string; displayName: string }) {
  const [mode, setMode] = useState<Mode>("preguntar");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(text = message) {
    const value = text.trim();
    if (!value || loading) return;
    setLoading(true);
    setError(null);
    setResponse(null);
    const res = await fetch("/api/inicio/command", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode, message: value }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null) as { response?: string; error?: { message?: string } } | null;
    setLoading(false);
    if (!res?.ok) {
      setError(data?.error?.message ?? "No se pudo procesar la solicitud.");
      return;
    }
    setResponse(data?.response ?? "Listo.");
    setMessage("");
  }

  const active = MODES.find((item) => item.id === mode)!;

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <header className="border-b px-6 py-4 text-sm font-semibold uppercase tracking-wide text-text-2">
        Inicio
      </header>
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center px-6 py-10 text-center">
        <Hand className="h-16 w-16 text-brand" strokeWidth={1.4} />
        <h1 className="mt-6 text-3xl font-semibold tracking-tight text-foreground">
          ¡{greeting}, {displayName}!
        </h1>
        <p className="mt-2 text-base text-text-2">¿En qué estás pensando hoy?</p>

        <div className="mt-8 flex w-full justify-center gap-8 border-b" role="tablist" aria-label="Modo de acción">
          {MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={mode === item.id}
              onClick={() => { setMode(item.id); setResponse(null); setError(null); }}
              className={cn(
                "border-b-2 px-2 pb-3 text-sm font-medium transition-colors",
                mode === item.id ? "border-brand text-foreground" : "border-transparent text-text-2 hover:text-foreground"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-6 w-full rounded-xl border border-border bg-card p-4 shadow-sm focus-within:border-brand">
          <Textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void submit();
              }
            }}
            placeholder={active.placeholder}
            className="min-h-28 resize-none border-0 bg-transparent text-base shadow-none focus-visible:ring-0"
          />
          <div className="flex justify-end">
            <Button disabled={!message.trim() || loading} onClick={() => void submit()} aria-label="Enviar">
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        {response && (
          <Card className="mt-4 w-full text-left">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Sparkles className="h-4 w-4 text-brand" /> Resultado
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-text-2">{response}</CardContent>
          </Card>
        )}

        <div className="mt-8 w-full">
          <p className="mb-3 text-left text-xs font-semibold uppercase tracking-wide text-text-3">Accesos rápidos</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {SUGGESTIONS[mode].map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => { setMessage(suggestion); void submit(suggestion); }}
                className="rounded-lg border bg-card p-4 text-left text-sm text-text-2 transition-colors hover:border-brand hover:text-foreground"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-8 flex flex-wrap justify-center gap-4 text-xs text-text-3">
          <Link href="/copiloto" className="underline">Abrir Copiloto</Link>
          <Link href="/agent" className="underline">Configurar Agente</Link>
          <Link href="/ia-automatizacion" className="underline">IA y Automatización</Link>
        </div>
      </div>
    </div>
  );
}
