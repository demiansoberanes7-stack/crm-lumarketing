"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { DataFields } from "@/components/ui/data-fields";
import Link from "next/link";
import { Bot, FileText, Send, Sparkles, Workflow, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "agentes", label: "Agentes", icon: Bot },
  { id: "automatizaciones", label: "Automatizaciones", icon: Workflow },
  { id: "plantillas", label: "Plantillas", icon: FileText },
  { id: "difusiones", label: "Difusiones", icon: Send },
  { id: "reglas", label: "Reglas de ejecución", icon: Zap },
] as const;

type Tab = (typeof TABS)[number]["id"];

function ActionLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-card px-3 text-sm font-medium transition-colors hover:bg-accent">
      {children}
    </Link>
  );
}

type AutomationRule = {
  id: string;
  name: string;
  trigger: string;
  messageText: string;
  delayHours: number;
  enabled: boolean;
  channel: string;
};

export function IaHubClient() {
  const [tab, setTab] = useState<Tab>("agentes");
  const [agentEnabled, setAgentEnabled] = useState<boolean | null>(null);
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [campaigns, setCampaigns] = useState<unknown[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [agent, automation, broadcasts] = await Promise.allSettled([
      fetch("/api/agent/profile").then((res) => res.ok ? res.json() : null),
      fetch("/api/automations/rules").then((res) => res.ok ? res.json() : null),
      fetch("/api/broadcasts").then((res) => res.ok ? res.json() : null),
    ]);
    const agentValue = agent.status === "fulfilled" ? agent.value as { profile?: { enabled?: boolean } } | null : null;
    setAgentEnabled(agentValue?.profile?.enabled ?? false);
    const automationValue = automation.status === "fulfilled" ? automation.value as { rules?: AutomationRule[] | null } | null : null;
    setRules(Array.isArray(automationValue?.rules) ? automationValue.rules! : []);
    const broadcastValue = broadcasts.status === "fulfilled" ? broadcasts.value as { campaigns?: unknown[] } | null : null;
    setCampaigns(broadcastValue?.campaigns ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function toggleAgent() {
    setLoading(true);
    const res = await fetch("/api/agent/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: !agentEnabled }),
    }).catch(() => null);
    setLoading(false);
    if (!res?.ok) { setMessage("No se pudo actualizar el agente."); return; }
    setAgentEnabled(!agentEnabled);
    setMessage(agentEnabled ? "Agente desactivado." : "Agente activado.");
  }

  const summary = [
    { label: "Agente", value: agentEnabled ? "Activo" : "Inactivo", href: "/settings/agent", icon: Bot },
    { label: "Automatizaciones", value: String(rules.length), href: "/automations", icon: Workflow },
    { label: "Difusiones", value: String(campaigns.length), href: "/broadcasts", icon: Send },
    { label: "Agente", value: "Consultar", href: "/inicio", icon: Sparkles },
  ];

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <header className="border-b px-6 py-4">
        <h1 className="text-lg font-semibold">IA y Automatización</h1>
        <p className="text-sm text-text-2">Un equipo de IA para atender, crear y activar tu negocio.</p>
      </header>
      <div className="mx-auto w-full max-w-6xl space-y-6 px-6 py-8">
        <div className="rounded-2xl bg-primary-tint p-6">
          <h2 className="text-2xl font-semibold">Agentes que acompañan a tus clientes 24/7</h2>
          <p className="mt-2 max-w-2xl text-sm text-text-2">
            Configura el agente, crea automatizaciones, prepara plantillas y lanza difusiones desde un solo lugar.
          </p>
          <Button className="mt-4" disabled={loading} onClick={() => void toggleAgent()}>
            {agentEnabled ? "Desactivar agente" : "Activa tu agente de IA"}
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {summary.map((item) => {
            const Icon = item.icon;
            return (
              <Link key={item.label} href={item.href} className="rounded-xl border bg-card p-4 transition-colors hover:border-brand">
                <Icon className="h-5 w-5 text-brand" />
                <p className="mt-3 text-xs text-text-2">{item.label}</p>
                <p className="text-xl font-semibold">{item.value}</p>
              </Link>
            );
          })}
        </div>

        {message && <p role="status" className="text-sm text-success-text">{message}</p>}

        <div className="flex flex-wrap gap-2 border-b pb-2" role="tablist" aria-label="Secciones de IA">
          {TABS.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={cn("flex items-center gap-2 rounded-full border px-3 py-2 text-sm", tab === item.id ? "border-brand bg-brand-tint text-foreground" : "border-border-strong text-text-2")}>
                <Icon className="h-4 w-4" /> {item.label}
              </button>
            );
          })}
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">{TABS.find((item) => item.id === tab)?.label}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-text-2">
            {tab === "agentes" && (
              <div className="space-y-3">
                <p>El agente responde conversaciones, aplica reglas y puede agendar citas cuando la agenda está activa.</p>
                <div className="flex flex-wrap gap-2">
                  <ActionLink href="/settings/agent">Configurar agente</ActionLink>
                  <ActionLink href="/inicio">Abrir agente</ActionLink>
                  <ActionLink href="/lab">Laboratorio</ActionLink>
                </div>
              </div>
            )}
            {tab === "automatizaciones" && (
              <div className="space-y-3">
                <p>Dispara mensajes por cambio de etapa, inactividad, lead nuevo o falta de respuesta.</p>
                <ActionLink href="/automations">Administrar automatizaciones</ActionLink>
              </div>
            )}
            {tab === "plantillas" && (
              <div className="space-y-3">
                <p>Prepara respuestas y plantillas aprobadas para WhatsApp y otros canales.</p>
                <div className="flex flex-wrap gap-2">
                  <ActionLink href="/settings/whatsapp">Plantillas de WhatsApp</ActionLink>
                  <ActionLink href="/broadcasts">Plantillas de difusión</ActionLink>
                </div>
              </div>
            )}
            {tab === "difusiones" && (
              <div className="space-y-3">
                <p>{campaigns.length} campañas registradas. Crea audiencias desde Segmentos y programa el envío.</p>
                <div className="flex flex-wrap gap-2">
                  <ActionLink href="/broadcasts">Ver difusiones</ActionLink>
                  <ActionLink href="/segmentos">Crear audiencia</ActionLink>
                </div>
              </div>
            )}
            {tab === "reglas" && (
              <div className="space-y-2">
                {rules.length === 0 ? <p>No hay reglas de automatización guardadas.</p> : rules.map((rule) => (
                  <div key={rule.id} className="rounded-lg border p-3">
                    <p className="font-medium text-foreground">{rule.name}</p>
                    <DataFields layout="lines" className="mt-1" items={[
                      { label: "Se activa", value: rule.trigger },
                      { label: "Canal", value: rule.channel },
                      { label: "Espera", value: `${rule.delayHours} h` },
                    ]} />
                    <p className="mt-1 line-clamp-2 text-xs">{rule.messageText}</p>
                    <p className="mt-1 text-xs font-medium">{rule.enabled ? "Activa" : "Pausada"}</p>
                  </div>
                ))}
                <ActionLink href="/automations">Editar reglas</ActionLink>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
