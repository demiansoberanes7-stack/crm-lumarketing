"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import { AiProviderCard } from "@/components/settings/ai-provider-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { COPILOT_DATA_SOURCES, type CopilotAccessMode, type CopilotDataSource } from "@/lib/copilot-config";

type Settings = { accessMode: CopilotAccessMode; dataSources: CopilotDataSource[] };

export function CopilotClient() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/copilot/settings", { cache: "no-store" });
      const data = await response.json().catch(() => null) as { settings?: Settings; error?: { message?: string } } | null;
      if (!response.ok || !data?.settings) throw new Error(data?.error?.message ?? "No se pudo cargar la configuración");
      setSettings({ accessMode: "all", dataSources: COPILOT_DATA_SOURCES.map((source) => source.key) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo cargar la configuración");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (!settings) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
        {busy && <RefreshCw className="h-4 w-4 animate-spin" />}
        {error ? <span role="alert">{error}</span> : <span>Cargando la configuración del Copiloto…</span>}
        {error && <Button variant="outline" size="sm" onClick={() => void load()}>Reintentar</Button>}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header>
        <p className="kicker">Asistente de consulta</p>
        <h1 className="mt-1 flex items-center gap-2 text-xl font-semibold tracking-tight">
          <Sparkles className="h-5 w-5 text-brand" /> Alcance de datos del Copiloto
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-2">
          El Copiloto puede consultar la información de negocio de esta organización. Los tokens, contraseñas, claves API y credenciales privadas quedan excluidos.
        </p>
      </header>

      {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}

      <Card>
        <CardHeader>
          <CardTitle>Acceso a datos del negocio</CardTitle>
          <CardDescription>
            Acceso de solo lectura y limitado a la organización activa. Las conexiones se describen por su estado, nunca se leen sus secretos.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-success-soft bg-success-tint p-4">
            <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-success-text">Todo el negocio habilitado</p>
              <p className="mt-1 text-xs text-success-text">Clientes, prospectos, pipeline, inventario, ofertas, cobranza, proyectos, tareas, agenda y documentos.</p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {COPILOT_DATA_SOURCES.map((source) => (
              <div key={source.key} className="flex items-start gap-3 rounded-lg border p-3">
                <input
                  type="checkbox"
                  checked={settings.dataSources.includes(source.key)}
                  disabled
                  readOnly
                />
                <span>
                  <span className="block text-sm font-medium">{source.label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{source.description}</span>
                </span>
              </div>
            ))}
          </div>
          <p className="border-t pt-4 text-xs text-muted-foreground">El Copiloto no escribe en el CRM, no consulta credenciales y respeta el aislamiento de cada organización.</p>
        </CardContent>
      </Card>

      <AiProviderCard />
    </div>
  );
}
