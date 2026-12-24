"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Package, Plus, Trash2, Clock, Globe, Building2, GripVertical, ArrowUp, ArrowDown } from "lucide-react";
import { AiProviderCard } from "@/components/settings/ai-provider-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AGENT_FICHA_KEY_PATTERN,
  AGENT_RULE_OPTIONS,
  type AgentFichaField,
  type AgentRules,
} from "@/lib/agent-config";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { cn } from "@/lib/utils";
import { AgentActivity } from "./agent-activity";

function sameChannels(a: readonly Channel[], b: readonly Channel[]): boolean {
  return a.length === b.length && a.every((channel) => b.includes(channel));
}

type PipelineKeywordBlock = { keyword: string; stage: string };
type StageOption = { name: string; pipelines: string[] };

async function loadStageOptions(): Promise<StageOption[]> {
  const getJson = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(url);
    return response.json();
  };
  const { pipelines } = await getJson("/api/pipelines") as { pipelines: { key: string; name: string }[] };
  const byName = new Map<string, string[]>();
  await Promise.all(pipelines.map(async (pipeline) => {
    const { stages } = await getJson(`/api/pipeline/stages?pipeline=${encodeURIComponent(pipeline.key)}`) as { stages: { name: string }[] };
    for (const { name } of stages) byName.set(name, [...(byName.get(name) ?? []), pipeline.name]);
  }));
  return [...byName]
    .map(([name, names]) => ({ name, pipelines: [...new Set(names)] }))
    .sort((a, b) => a.name.localeCompare(b.name, "es-MX"));
}

function parseRuleBlocks(value: string | null): string[] {
  return (value ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function parsePipelineBlocks(value: string | null): PipelineKeywordBlock[] {
  return (value ?? "").split(/\r?\n/).flatMap((line) => {
    const texto = line.trim();
    if (!texto) return [];
    if (texto.includes("→")) {
      const [keyword = "", stage = ""] = texto.split("→");
      return [{ keyword: keyword.trim(), stage: stage.trim() }];
    }
    const dosPuntos = texto.indexOf(":");
    if (dosPuntos > 0) {
      const stage = texto.slice(0, dosPuntos).trim();
      return texto.slice(dosPuntos + 1).split(",")
        .map((keyword) => ({ keyword: keyword.trim(), stage }))
        .filter((block) => Boolean(block.keyword));
    }
    return [{ keyword: texto, stage: "" }];
  }).filter((block) => block.keyword || block.stage);
}

function moveBlock<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

const AGENT_TABS = [
  { id: "identidad", label: "Identidad" },
  { id: "capacidades", label: "Capacidades" },
  { id: "actividad", label: "Actividad" },
  { id: "seguridad", label: "Seguridad" },
] as const;

type AgentTab = (typeof AGENT_TABS)[number]["id"];

type Profile = {
  enabled: boolean;
  name: string;
  tone: string | null;
  instructions: string | null;
  escalationRules: string | null;
  greeting: string | null;
  pipelineKeywords: string | null;
  fichaFields: AgentFichaField[];
  rules: AgentRules;
  maxResponseWaitSeconds: number;
  responseLanguage: string;
  fallbackLanguage: string;
  reactWithEmoji: boolean;
  activeInNewConversations: boolean;
  disabledChannels: Channel[];
  businessIndustry: string | null;
  businessLocation: string | null;
  businessDescription: string | null;
};

type KbEntry = {
  id: string;
  kind: "qa" | "block";
  question: string | null;
  answer: string | null;
  content: string | null;
};

export function AgentClient() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [availableChannels, setAvailableChannels] = useState<Channel[]>([]);
  /** Si esta instancia trae agenda: manda el enlace de «Configurar horario». */
  const [agenda, setAgenda] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(true);
  const [entries, setEntries] = useState<KbEntry[]>([]);
  const [kbSize, setKbSize] = useState<{ chars: number; warnAt: number; warning: boolean } | null>(null);
  const [catalogCount, setCatalogCount] = useState(0);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [tab, setTab] = useState<AgentTab>("identidad");

  const refetch = useCallback(async () => {
    setLoadFailed(false);
    const [p, kb, size, cat] = await Promise.all([
      fetch("/api/agent/profile").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/kb").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/kb/size").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/catalog").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null, null, null]);
    if (p) {
      setProfile(p.profile);
      setAvailableChannels(Array.isArray(p.channels) ? p.channels : []);
      setAgenda(p.agenda === true);
      setAiConfigured(p.aiConfigured);
    } else {
      setLoadFailed(true);
    }
    if (kb) setEntries(kb.entries);
    if (size) setKbSize(size);
    if (cat?.products) setCatalogCount(cat.products.length);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  if (!profile) {
    if (loadFailed) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
          <span>No se pudo cargar la configuración del agente.</span>
          <button
            type="button"
            className="rounded border px-3 py-1 hover:bg-accent"
            onClick={() => void refetch()}
          >
            Reintentar
          </button>
        </div>
      );
    }
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Cargando…
      </div>
    );
  }

  async function saveProfile(patch: Partial<Profile>) {
    setSaveError("");
    const response = await fetch("/api/agent/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => null);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setSaved(false);
      setSaveError(data?.error?.message ?? "No se pudo guardar la configuración del agente.");
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    // Cada tarjeta conserva su propio borrador: guardar una no recarga las
    // demás, que perdían lo escrito y sin guardar.
    setProfile((current) => (current ? { ...current, ...patch } : current));
  }

  return (
    <div data-guided className="flex h-full min-w-0 flex-col overflow-y-auto">
      <header data-guide-hide className="sticky top-0 z-10 shrink-0 border-b bg-background/90 px-4 py-3 backdrop-blur sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="kicker">Operación · Agente</p>
            <h1 className="mt-1 truncate text-[20px] font-semibold tracking-[-0.02em]">
              {profile.name || "Agente de IA"}
            </h1>
            {/* Conexión (¿hay proveedor?) y ejecución (¿está encendido?) son
                estados distintos: el agente puede tener proveedor y estar
                apagado, o estar encendido en unos canales y en otros no. */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "rounded-full px-2.5 py-1 text-[11px] font-semibold",
                  aiConfigured
                    ? "bg-success-tint text-success-text"
                    : "bg-warning-tint text-warning-text"
                )}
              >
                Conexión · {aiConfigured ? "con proveedor" : "sin proveedor"}
              </span>
              <span
                className={cn(
                  "rounded-full px-2.5 py-1 text-[11px] font-semibold",
                  profile.enabled ? "bg-brand-soft text-brand-text" : "bg-subtle text-text-2"
                )}
              >
                Ejecución · {profile.enabled ? "encendida" : "apagada"}
              </span>
              {profile.disabledChannels.length > 0 ? (
                <span className="rounded-full bg-subtle px-2.5 py-1 text-[11px] font-semibold text-text-2">
                  {profile.disabledChannels.length} canal
                  {profile.disabledChannels.length === 1 ? "" : "es"} apagado
                  {profile.disabledChannels.length === 1 ? "" : "s"}
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-3">
            {saved && <span className="text-xs text-primary">Guardado ✓</span>}
            <span className="shrink-0 text-[12px] text-text-2">
              {profile.enabled ? "Encendido" : "Apagado"}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={profile.enabled}
              aria-label={profile.enabled ? "Apagar agente" : "Encender agente"}
              disabled={!aiConfigured && !profile.enabled}
              onClick={() => void saveProfile({ enabled: !profile.enabled })}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors after:absolute after:-inset-x-2 after:-inset-y-2 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 ${
                profile.enabled ? "bg-brand" : "bg-border-strong"
              }`}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-knob shadow-sm transition-transform ${
                  profile.enabled ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>

        <nav
          role="tablist"
          aria-label="Secciones del agente"
          className="mt-3 flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {AGENT_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls={`agent-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={cn(
                "-mb-px shrink-0 border-b-2 px-3 py-2 text-[13px] font-medium transition-colors duration-150",
                tab === item.id
                  ? "border-brand-text text-foreground"
                  : "border-transparent text-text-2 hover:text-foreground"
              )}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <div className="space-y-4 p-4 sm:space-y-6 sm:p-6">
        {saveError && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{saveError}</p>}

        {/* Identidad y Capacidades siguen montadas al cambiar de pestaña para no
            perder lo que aún no se guarda. */}
        <div id="agent-tab-identidad" role="tabpanel" className={cn("grid min-w-0 gap-4 sm:gap-6 lg:grid-cols-2", tab !== "identidad" && "hidden")}>
              <div className="min-w-0 space-y-4 sm:space-y-6">
                <ProfileSection profile={profile} onSave={saveProfile} />
              </div>
              <div className="min-w-0 space-y-4 sm:space-y-6">
                <BusinessInfoSection profile={profile} agenda={agenda} onSave={saveProfile} />
              </div>
        </div>

        <div id="agent-tab-capacidades" role="tabpanel" className={cn("grid min-w-0 gap-4 sm:gap-6 lg:grid-cols-2", tab !== "capacidades" && "hidden")}>
              <div className="min-w-0 space-y-4 sm:space-y-6">
                <ResponseSection
                  profile={profile}
                  channels={availableChannels}
                  onSave={saveProfile}
                />
                <AgentRulesSection rules={profile.rules} onSave={saveProfile} />
                <FichaFieldsSection fields={profile.fichaFields} onSave={saveProfile} />
              </div>
              <div className="min-w-0 space-y-4 sm:space-y-6">
                <KbSection entries={entries} kbSize={kbSize} catalogCount={catalogCount} strictKnowledgeBase={profile.rules.strictKnowledgeBase} onChanged={() => void refetch()} />
              </div>
        </div>

        <div id="agent-tab-actividad" role="tabpanel">
          {tab === "actividad" ? <AgentActivity /> : null}
        </div>

        <div id="agent-tab-seguridad" role="tabpanel" className="grid min-w-0 gap-4 sm:gap-6 lg:grid-cols-2">
          {tab === "seguridad" ? (
            <>
              <div className="min-w-0 space-y-4 sm:space-y-6">
                <AiProviderCard />
                <Card>
                  <CardHeader>
                    <CardTitle>Ejecución por canal</CardTitle>
                    <CardDescription>
                      El agente está {profile.enabled ? "encendido" : "apagado"}. Los canales apagados
                      se contestan solo a mano; se cambian en Capacidades.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {availableChannels.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Ningún canal conectado todavía.
                      </p>
                    ) : (
                      availableChannels.map((channel) => {
                        const off = profile.disabledChannels.includes(channel);
                        return (
                          <div key={channel} className="flex items-center justify-between gap-2 text-sm">
                            <span>{CHANNEL_LABEL[channel] ?? channel}</span>
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                                off ? "bg-subtle text-text-2" : "bg-success-tint text-success-text"
                              )}
                            >
                              {off ? "Manual" : "IA"}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </CardContent>
                </Card>
              </div>
              <div className="min-w-0 space-y-4 sm:space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Límites activos</CardTitle>
                    <CardDescription>
                      Lo que el agente puede hacer sin aprobación humana.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {AGENT_RULE_OPTIONS.map((option) => {
                      const on = profile.rules[option.key];
                      return (
                        <div key={option.key} className="flex items-start justify-between gap-3 text-sm">
                          <span className="min-w-0">{option.title}</span>
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                              on ? "bg-success-tint text-success-text" : "bg-subtle text-text-2"
                            )}
                          >
                            {on ? "Sí" : "No"}
                          </span>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>Escalado a humano</CardTitle>
                    <CardDescription>
                      Cuándo se traspasa la conversación a una persona. Se edita en Identidad.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <p className="whitespace-pre-wrap rounded-lg border border-border bg-subtle p-3 text-[12.5px] text-text-2">
                      {profile.escalationRules?.trim() ||
                        "Sin reglas escritas: el agente escala cuando el cliente lo pide o cuando no puede resolver."}
                    </p>
                  </CardContent>
                </Card>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ProfileSection({
  profile,
  onSave,
}: {
  profile: Profile;
  onSave: (patch: Partial<Profile>) => Promise<void>;
}) {
  const [form, setForm] = useState(profile);
  const [escalationBlocks, setEscalationBlocks] = useState(() => parseRuleBlocks(profile.escalationRules));
  const [pipelineBlocks, setPipelineBlocks] = useState(() => parsePipelineBlocks(profile.pipelineKeywords));
  const [stageOptions, setStageOptions] = useState<StageOption[] | null>(null);
  const [draggingRule, setDraggingRule] = useState<number | null>(null);
  const [draggingKeyword, setDraggingKeyword] = useState<number | null>(null);

  // Las etapas destino son las que ya existen en los pipelines; el agente usa
  // las del tablero donde esté el lead, así que cada una dice a cuál pertenece.
  useEffect(() => {
    let alive = true;
    void loadStageOptions().then((options) => {
      if (alive) setStageOptions(options);
    }).catch(() => null);
    return () => { alive = false; };
  }, []);

  const stageExists = (name: string) =>
    !stageOptions || stageOptions.some((option) => option.name.toLowerCase() === name.trim().toLowerCase());
  const orphanCount = pipelineBlocks.filter(({ stage }) => stage.trim() && !stageExists(stage)).length;
  const incomplete = pipelineBlocks.some(({ keyword, stage }) => Boolean(keyword.trim()) !== Boolean(stage.trim()));

  function save() {
    const escalationRules = escalationBlocks.map((rule) => rule.trim()).filter(Boolean).join("\n") || null;
    const pipelineKeywords = pipelineBlocks
      .filter(({ keyword, stage }) => keyword.trim() && stage.trim())
      .map(({ keyword, stage }) => `${keyword.trim()} → ${stage.trim()}`)
      .join("\n") || null;
    void onSave({
      name: form.name,
      tone: form.tone,
      instructions: form.instructions,
      greeting: form.greeting,
      escalationRules,
      pipelineKeywords,
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Comportamiento</CardTitle>
        <CardDescription>
          Cómo se presenta y actúa el agente al responder a tus clientes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="agent-name">Nombre del agente</Label>
          <Input
            id="agent-name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="agent-tone">Tono</Label>
          <Input
            id="agent-tone"
            placeholder="p. ej. cercano y directo, con usted"
            value={form.tone ?? ""}
            onChange={(e) => setForm({ ...form, tone: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="agent-instructions">Instrucciones</Label>
          <Textarea
            id="agent-instructions"
            rows={5}
            placeholder="Qué debe y no debe hacer el agente…"
            value={form.instructions ?? ""}
            onChange={(e) => setForm({ ...form, instructions: e.target.value })}
          />
        </div>
        <div className="space-y-2" data-agent-escalation-blocks>
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label>Reglas de escalado</Label>
              <p className="text-xs text-muted-foreground">Arrastra los bloques para ordenar cuándo pasar a un asesor.</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => setEscalationBlocks((items) => [...items, ""])}>
              <Plus className="h-4 w-4" /> Agregar regla
            </Button>
          </div>
          {escalationBlocks.length === 0 ? (
            <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Sin reglas. Agrega una para definir cuándo debe intervenir una persona.</p>
          ) : (
            <ol className="space-y-2">
              {escalationBlocks.map((rule, index) => (
                <li
                  key={`rule-${index}`}
                  data-agent-rule-block
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    const from = Number(event.dataTransfer.getData("text/plain"));
                    setEscalationBlocks((items) => moveBlock(items, from, index));
                    setDraggingRule(null);
                  }}
                  className={cn("flex items-start gap-2 rounded-lg border bg-card p-2 shadow-sm transition-opacity", draggingRule === index && "opacity-50")}
                >
                  <button
                    type="button"
                    draggable
                    aria-label={`Arrastrar regla ${index + 1}`}
                    title="Arrastrar para ordenar"
                    onDragStart={(event) => {
                      setDraggingRule(index);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", String(index));
                    }}
                    onDragEnd={() => setDraggingRule(null)}
                    className="mt-1 cursor-grab rounded p-1 text-muted-foreground active:cursor-grabbing"
                  >
                    <GripVertical className="h-4 w-4" />
                  </button>
                  <Input
                    aria-label={`Regla de escalado ${index + 1}`}
                    value={rule}
                    onChange={(event) => setEscalationBlocks((items) => items.map((item, itemIndex) => itemIndex === index ? event.target.value : item))}
                    placeholder="Ej. Si hay una queja, transferir a un asesor"
                    className="min-w-0 flex-1"
                  />
                  <div className="flex shrink-0">
                    <Button type="button" size="icon" variant="ghost" disabled={index === 0} aria-label="Mover regla arriba" onClick={() => setEscalationBlocks((items) => moveBlock(items, index, index - 1))}><ArrowUp className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" disabled={index === escalationBlocks.length - 1} aria-label="Mover regla abajo" onClick={() => setEscalationBlocks((items) => moveBlock(items, index, index + 1))}><ArrowDown className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label={`Eliminar regla ${index + 1}`} onClick={() => setEscalationBlocks((items) => items.filter((_, itemIndex) => itemIndex !== index))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="space-y-2" data-agent-pipeline-blocks>
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label>Estados y palabras clave del pipeline</Label>
              <p className="text-xs text-muted-foreground">Escribe la palabra que dirá el cliente y elige la etapa a la que debe avanzar el lead. Si coinciden varias, gana la primera de la lista. Si el contacto aún no está en el pipeline, entra ahí. El agente nunca regresa un lead a una etapa anterior.</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => setPipelineBlocks((items) => [...items, { keyword: "", stage: "" }])}>
              <Plus className="h-4 w-4" /> Agregar estado
            </Button>
          </div>
          {orphanCount > 0 && (
            <div role="alert" data-agent-orphan-rules className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-soft bg-warning-tint p-3 text-xs text-warning-text">
              <span className="min-w-0 flex-1">
                {orphanCount === 1 ? "1 regla apunta" : `${orphanCount} reglas apuntan`} a una etapa que ya no existe y no {orphanCount === 1 ? "mueve" : "mueven"} nada. Elige otra etapa o quítalas.
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => setPipelineBlocks((items) => items.filter(({ stage }) => !stage.trim() || stageExists(stage)))}>
                Quitar sin etapa
              </Button>
            </div>
          )}
          {pipelineBlocks.length === 0 ? (
            <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Sin reglas de estado. Agrega una palabra y el estado al que moverá el lead.</p>
          ) : (
            <ol className="space-y-2">
              {pipelineBlocks.map((block, index) => (
                <li
                  key={`pipeline-${index}`}
                  data-agent-pipeline-block
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    const from = Number(event.dataTransfer.getData("text/plain"));
                    setPipelineBlocks((items) => moveBlock(items, from, index));
                    setDraggingKeyword(null);
                  }}
                  className={cn("flex items-start gap-2 rounded-lg border bg-card p-2 shadow-sm transition-opacity", draggingKeyword === index && "opacity-50")}
                >
                  <button
                    type="button"
                    draggable
                    aria-label={`Arrastrar estado ${index + 1}`}
                    title="Arrastrar para ordenar"
                    onDragStart={(event) => {
                      setDraggingKeyword(index);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", String(index));
                    }}
                    onDragEnd={() => setDraggingKeyword(null)}
                    className="mt-1 cursor-grab rounded p-1 text-muted-foreground active:cursor-grabbing"
                  >
                    <GripVertical className="h-4 w-4" />
                  </button>
                  <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                    <label className="block text-[11px] text-muted-foreground">
                      Palabra clave que mueve el lead
                      <Input
                        aria-label={`Palabra clave ${index + 1}`}
                        value={block.keyword}
                        onChange={(event) => setPipelineBlocks((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, keyword: event.target.value } : item))}
                        placeholder="Ej. me interesa"
                        className="mt-1"
                      />
                    </label>
                    <span className="hidden text-center text-muted-foreground sm:inline">→</span>
                    <label className="block text-[11px] text-muted-foreground">
                      Etapa destino
                      <select
                      aria-label={`Estado destino ${index + 1}`}
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={block.stage}
                      onChange={(event) => setPipelineBlocks((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, stage: event.target.value } : item))}
                    >
                      <option value="">Elige la etapa…</option>
                      {block.stage && !stageOptions?.some((option) => option.name === block.stage) && (
                        <option value={block.stage}>{block.stage}{stageExists(block.stage) ? "" : " (ya no existe)"}</option>
                      )}
                      {stageOptions?.map((option) => <option key={option.name} value={option.name}>{option.name} · {option.pipelines.join(", ")}</option>)}
                      </select>
                    </label>
                  </div>
                  <div className="flex shrink-0">
                    <Button type="button" size="icon" variant="ghost" disabled={index === 0} aria-label="Mover estado arriba" onClick={() => setPipelineBlocks((items) => moveBlock(items, index, index - 1))}><ArrowUp className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" disabled={index === pipelineBlocks.length - 1} aria-label="Mover estado abajo" onClick={() => setPipelineBlocks((items) => moveBlock(items, index, index + 1))}><ArrowDown className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label={`Eliminar estado ${index + 1}`} onClick={() => setPipelineBlocks((items) => items.filter((_, itemIndex) => itemIndex !== index))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="agent-greeting">Saludo</Label>
          <Input
            id="agent-greeting"
            placeholder="Saludo para conversaciones nuevas"
            value={form.greeting ?? ""}
            onChange={(e) => setForm({ ...form, greeting: e.target.value })}
          />
        </div>
        {incomplete && (
          <p role="alert" className="text-xs text-danger-text">Hay un estado sin palabra clave o sin etapa. Complétalo o elimínalo para guardar.</p>
        )}
        <Button className="min-h-11" disabled={incomplete || !form.name.trim()} onClick={save}>Guardar comportamiento</Button>
      </CardContent>
    </Card>
  );
}

function ResponseSection({
  profile,
  channels,
  onSave,
}: {
  profile: Profile;
  channels: Channel[];
  onSave: (patch: Partial<Profile>) => Promise<void>;
}) {
  const [wait, setWait] = useState(profile.maxResponseWaitSeconds);
  const [lang, setLang] = useState(profile.responseLanguage);
  const [fallback, setFallback] = useState(profile.fallbackLanguage);
  const [emoji, setEmoji] = useState(profile.reactWithEmoji);
  const [newConv, setNewConv] = useState(profile.activeInNewConversations);
  const [disabled, setDisabled] = useState<Channel[]>(profile.disabledChannels);

  const dirty =
    wait !== profile.maxResponseWaitSeconds ||
    lang !== profile.responseLanguage ||
    fallback !== profile.fallbackLanguage ||
    emoji !== profile.reactWithEmoji ||
    newConv !== profile.activeInNewConversations ||
    !sameChannels(disabled, profile.disabledChannels);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Clock className="h-4 w-4" /> Respuesta
        </CardTitle>
        <CardDescription>
          Controla cuándo y cómo responde el agente a tus clientes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="agent-wait">Espera máxima antes de responder</Label>
            <span className="text-sm font-medium tabular-nums">{wait} s</span>
          </div>
          <input
            id="agent-wait"
            type="range"
            min={0}
            max={30}
            step={1}
            value={wait}
            onChange={(e) => setWait(Number(e.target.value))}
            className="w-full accent-primary"
          />
          <p className="text-xs text-muted-foreground">
            Desde el primer mensaje, el agente espera este tiempo y contesta en
            una sola respuesta todo lo que el cliente haya escrito.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="agent-lang">Idioma de respuesta</Label>
            <select
              id="agent-lang"
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-card px-2 text-sm"
            >
              <option value="auto">Automático — el del cliente</option>
              <option value="es">Español</option>
              <option value="en">English</option>
              <option value="pt">Português</option>
              <option value="fr">Français</option>
            </select>
          </div>
          <div className={cn("space-y-1.5", lang !== "auto" && "opacity-50")}>
            <Label htmlFor="agent-fallback-lang">Idioma de respaldo</Label>
            <select
              id="agent-fallback-lang"
              value={fallback}
              disabled={lang !== "auto"}
              onChange={(e) => setFallback(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-card px-2 text-sm"
            >
              <option value="es">Español</option>
              <option value="en">English</option>
              <option value="pt">Português</option>
              <option value="fr">Français</option>
            </select>
          </div>
        </div>
        <div className="space-y-1">
          <label className="flex items-center justify-between rounded-md border p-3">
            <span className="text-sm font-medium">Reaccionar con emoji</span>
            <input
              type="checkbox"
              checked={emoji}
              onChange={(e) => setEmoji(e.target.checked)}
              className="h-5 w-5 accent-primary"
            />
          </label>
          <p className="text-xs text-muted-foreground">
            El agente marca 👍 el mensaje del cliente mientras prepara la
            respuesta. Solo en WhatsApp conectado por QR o con la API de Meta;
            los demás canales responden sin reacción.
          </p>
        </div>
        <div className="space-y-1">
          <label className="flex items-center justify-between rounded-md border p-3">
            <span className="text-sm font-medium">Activo en conversaciones nuevas</span>
            <input
              type="checkbox"
              checked={newConv}
              onChange={(e) => setNewConv(e.target.checked)}
              className="h-5 w-5 accent-primary"
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Apagado, el agente no saluda primero: espera a que alguien de tu
            equipo responda y, desde ahí, se suma a esa conversación.
          </p>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Canales donde responde la IA</p>
          <p className="text-xs text-muted-foreground">
            Apaga un canal para que la IA no conteste en ninguno de sus chats.
            El interruptor de cada conversación sigue disponible en la Bandeja.
          </p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {channels.map((channel) => {
              const on = !disabled.includes(channel);
              return (
                <label
                  key={channel}
                  className="flex items-center justify-between rounded-md border p-3"
                >
                  <span className="text-sm font-medium">
                    {CHANNEL_LABEL[channel]}
                  </span>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      setDisabled((prev) =>
                        on
                          ? [...prev, channel]
                          : prev.filter((item) => item !== channel)
                      )
                    }
                    className="h-5 w-5 accent-primary"
                  />
                </label>
              );
            })}
          </div>
          {channels.length > 0 && disabled.length >= channels.length && (
            <p className="text-xs text-warning-text">
              La IA queda apagada en todos los canales: no responderá ningún
              chat de la Bandeja.
            </p>
          )}
        </div>
        {dirty && (
          <Button
            className="min-h-11"
            onClick={() =>
              void onSave({
                maxResponseWaitSeconds: wait,
                responseLanguage: lang,
                fallbackLanguage: fallback,
                reactWithEmoji: emoji,
                activeInNewConversations: newConv,
                disabledChannels: disabled,
              })
            }
          >
            Guardar respuesta
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function BusinessInfoSection({
  profile,
  agenda,
  onSave,
}: {
  profile: Profile;
  /** Sin AGENDA la pantalla de horario no existe: el enlace no se muestra. */
  agenda: boolean;
  onSave: (patch: Partial<Profile>) => Promise<void>;
}) {
  const [industry, setIndustry] = useState(profile.businessIndustry ?? "");
  const [location, setLocation] = useState(profile.businessLocation ?? "");
  const [description, setDescription] = useState(profile.businessDescription ?? "");

  const dirty =
    industry !== (profile.businessIndustry ?? "") ||
    location !== (profile.businessLocation ?? "") ||
    description !== (profile.businessDescription ?? "");

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4" /> Información de negocio
            </CardTitle>
            <CardDescription>
              El agente usa estos datos para contextualizar sus respuestas.
            </CardDescription>
          </div>
          {/* El enlace vivía en /settings/agenda, una ruta que no existe: al
              hacer clic salía el 404. La pantalla real es Ajustes → Calendario,
              y solo existe si esta instancia corre con la agenda encendida. */}
          {agenda && (
            <Link
              href="/settings/calendar"
              className="flex items-center gap-1 text-xs text-primary underline hover:no-underline"
            >
              <Globe className="h-3.5 w-3.5" />
              Configurar horario
            </Link>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="biz-industry">Industria</Label>
            <Input
              id="biz-industry"
              placeholder="p. ej. Belleza, Construcción, Tecnología"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="biz-location">Ubicación</Label>
            <Input
              id="biz-location"
              placeholder="p. ej. Colonia Roma, CDMX"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="biz-description">Descripción de la empresa</Label>
          <Textarea
            id="biz-description"
            rows={4}
            placeholder="Somos un salón de belleza en la Colonia Roma. Te atendemos por WhatsApp para agendar tu cita…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        {dirty && (
          <Button
            className="min-h-11"
            onClick={() =>
              void onSave({
                businessIndustry: industry || null,
                businessLocation: location || null,
                businessDescription: description || null,
              })
            }
          >
            Guardar información
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function AgentRulesSection({
  rules,
  onSave,
}: {
  rules: AgentRules;
  onSave: (patch: Partial<Profile>) => Promise<void>;
}) {
  const [form, setForm] = useState(rules);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reglas del agente</CardTitle>
        <CardDescription>Activa o pausa las decisiones automáticas del modelo.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {AGENT_RULE_OPTIONS.map((rule) => (
          <label key={rule.key} className="flex min-w-0 items-start gap-3 rounded-md border p-3 transition-colors hover:bg-subtle">
            <input
              type="checkbox"
              checked={form[rule.key]}
              onChange={(event) => setForm({ ...form, [rule.key]: event.target.checked })}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{rule.title}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{rule.description}</span>
            </span>
          </label>
        ))}
        <Button className="min-h-11" onClick={() => void onSave({ rules: form })}>Guardar reglas</Button>
      </CardContent>
    </Card>
  );
}

function FichaFieldsSection({
  fields,
  onSave,
}: {
  fields: AgentFichaField[];
  onSave: (patch: Partial<Profile>) => Promise<void>;
}) {
  const [form, setForm] = useState(fields);

  const keys = form.map((field) => field.key);
  const duplicateKeys = new Set(keys.filter((key, index) => keys.indexOf(key) !== index));
  const invalid = form.some((field) => !AGENT_FICHA_KEY_PATTERN.test(field.key) || !field.label.trim()) || duplicateKeys.size > 0;

  function updateField(index: number, patch: Partial<AgentFichaField>) {
    setForm((current) => current.map((field, fieldIndex) => fieldIndex === index ? { ...field, ...patch } : field));
  }

  function addField() {
    let number = form.length + 1;
    let key = `campo_${number}`;
    while (form.some((field) => field.key === key)) {
      number += 1;
      key = `campo_${number}`;
    }
    setForm([...form, { key, label: `Campo ${number}` }]);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Campos de ficha</CardTitle>
        <CardDescription>Define qué datos recopila el agente en cada contacto. La clave se guarda en la ficha; la etiqueta se muestra aquí.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {form.map((field, index) => (
          <div key={`${field.key}-${index}`} className="grid min-w-0 grid-cols-1 items-end gap-2 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={`ficha-label-${index}`}>Nombre del campo</Label>
              <Input
                id={`ficha-label-${index}`}
                value={field.label}
                maxLength={60}
                onChange={(event) => updateField(index, { label: event.target.value })}
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={`ficha-key-${index}`}>Clave técnica</Label>
              <Input
                id={`ficha-key-${index}`}
                value={field.key}
                maxLength={40}
                onChange={(event) => updateField(index, { key: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })}
                aria-invalid={!AGENT_FICHA_KEY_PATTERN.test(field.key) || duplicateKeys.has(field.key)}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11 justify-self-end text-muted-foreground hover:text-destructive"
              aria-label={`Eliminar campo ${field.label}`}
              title={form.length === 1 ? "Mantén al menos un campo" : `Eliminar ${field.label}`}
              disabled={form.length === 1}
              onClick={() => setForm((current) => current.filter((_, fieldIndex) => fieldIndex !== index))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        {invalid && <p role="alert" className="text-xs text-danger-text">Corrige las claves duplicadas o inválidas antes de guardar.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="min-h-11" onClick={addField} disabled={form.length >= 12}>
            <Plus className="h-4 w-4" /> Agregar campo
          </Button>
          <Button className="min-h-11" disabled={invalid} onClick={() => void onSave({ fichaFields: form })}>Guardar campos</Button>
        </div>
        <p className="text-xs text-muted-foreground">La clave usa minúsculas, números y guion bajo; por ejemplo, <code>presupuesto</code>.</p>
      </CardContent>
    </Card>
  );
}

function KbSection({
  entries,
  kbSize,
  catalogCount,
  strictKnowledgeBase,
  onChanged,
}: {
  entries: KbEntry[];
  kbSize: { chars: number; warnAt: number; warning: boolean } | null;
  catalogCount: number;
  strictKnowledgeBase: boolean;
  onChanged: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [block, setBlock] = useState("");
  const [kbError, setKbError] = useState("");

  async function addQa() {
    if (!question.trim() || !answer.trim()) return;
    setKbError("");
    const res = await fetch("/api/kb", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "qa", question, answer }),
    }).catch(() => null);
    if (!res?.ok) {
      // No vaciar los campos si el servidor no guardó: se pierde lo tecleado.
      setKbError("No se pudo guardar la entrada. Revisa la conexión e inténtalo de nuevo.");
      return;
    }
    setQuestion("");
    setAnswer("");
    onChanged();
  }

  async function addBlock() {
    if (!block.trim()) return;
    setKbError("");
    const res = await fetch("/api/kb", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "block", content: block }),
    }).catch(() => null);
    if (!res?.ok) {
      setKbError("No se pudo guardar el bloque. Revisa la conexión e inténtalo de nuevo.");
      return;
    }
    setBlock("");
    onChanged();
  }

  async function remove(id: string) {
    const res = await fetch(`/api/kb/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      setKbError("No se pudo eliminar la entrada.");
      return;
    }
    onChanged();
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Knowledge base</CardTitle>
            <CardDescription>
              {strictKnowledgeBase
                ? "Fuente de verdad del agente: si un dato no está aquí ni en el catálogo, no lo afirma."
                : "Referencia del negocio que el agente utiliza para responder."}
            </CardDescription>
          </div>
          {kbSize && (
            <Badge variant={kbSize.warning ? "warning" : "secondary"}>
              {kbSize.chars.toLocaleString("es-MX")} caracteres
            </Badge>
          )}
        </div>
        {kbSize?.warning && (
          <p className="text-xs text-warning-text">
            El conocimiento se acerca al límite del contexto del modelo (v1 lo
            inyecta completo en cada turno). Considera depurar entradas.
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {kbError && (
          <p role="alert" className="text-xs text-danger-text">{kbError}</p>
        )}
        {catalogCount > 0 && (
          <div className="flex items-center gap-2 rounded-md border border-brand-soft bg-brand-tint p-3 text-sm">
            <Package className="h-4 w-4 text-primary shrink-0" />
            <span>
              El bot conoce automáticamente <strong>{catalogCount}</strong> {catalogCount === 1 ? "producto del" : "productos del"} catálogo.
            </span>
          </div>
        )}

        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm font-medium">Nueva pregunta / respuesta</p>
          <Input
            placeholder="Pregunta (p. ej. ¿Hacen envíos?)"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <Textarea
            placeholder="Respuesta"
            rows={2}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
          <Button
            size="sm"
            className="min-h-11"
            onClick={() => void addQa()}
            disabled={!question.trim() || !answer.trim()}
          >
            <Plus className="h-4 w-4" /> Agregar P/R
          </Button>
        </div>

        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm font-medium">Nuevo bloque de texto libre</p>
          <Textarea
            placeholder="Horarios, direcciones, políticas…"
            rows={3}
            value={block}
            onChange={(e) => setBlock(e.target.value)}
          />
          <Button size="sm" className="min-h-11" onClick={() => void addBlock()} disabled={!block.trim()}>
            <Plus className="h-4 w-4" /> Agregar bloque
          </Button>
        </div>

        <ul className="space-y-2">
          {entries.map((e) => (
            <li key={e.id} className="flex items-start gap-2 rounded-md border p-3">
              <div className="min-w-0 flex-1 text-sm">
                {e.kind === "qa" ? (
                  <>
                    <p className="font-medium">{e.question}</p>
                    <p className="mt-0.5 text-muted-foreground">{e.answer}</p>
                  </>
                ) : (
                  <p className="whitespace-pre-wrap text-muted-foreground">{e.content}</p>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Eliminar entrada"
                onClick={() => void remove(e.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
          {entries.length === 0 && (
            <p className="py-2 text-center text-xs text-muted-foreground">
              Sin entradas todavía: agrega lo que el agente debe saber.
            </p>
          )}
        </ul>
      </CardContent>
    </Card>
  );
}
