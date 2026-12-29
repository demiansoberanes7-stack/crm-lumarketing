"use client";

import { recall, useRemembered } from "@/lib/remembered";
import { Loading } from "@/components/ui/loading";
import { useTapAway } from "@/lib/use-tap-away";
import { DataFields } from "@/components/ui/data-fields";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Check, MessageSquareText, Settings2, Trophy, XCircle, Calendar, Filter, Plus, ChevronDown, Repeat2 } from "lucide-react";
import type { LossReason, PriorityValue, StageDto } from "@/lib/types";
import {
  PIPELINE_LABELS,
  PIPELINE_NOUNS,
  type PipelineKey,
} from "@/lib/pipeline";
import { formatMoneyCents, sumable } from "@/lib/money";
import { clientApiFailure } from "@/lib/client-api-failure";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { mediumLabel } from "@/lib/contact-medium";
import { SOURCE_LABELS, isSourceValue } from "@/server/contact-source";
import { cn, formatPhone } from "@/lib/utils";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { useProgressive } from "@/components/ui/progressive-list";
import { INSIGHT_TONES, type InsightTone } from "@/lib/chart-colors";
import { ContactAvatar } from "@/components/avatar";
import { LoadError } from "@/components/load-error";
import { canManageTeam } from "@/lib/auth/team-roles";
import { Badge } from "@/components/ui/badge";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatTime } from "@/components/inbox/helpers";
import { StageManager } from "./stage-manager";
import { LossReasonDialog } from "./loss-reason-dialog";
import { AmountDialog } from "./amount-dialog";
import { PriorityBadge } from "./priority-picker";
import { LeadDrawer } from "./lead-drawer";
import { NewLeadDialog } from "./new-lead-dialog";
import { NewPipelineDialog } from "./new-pipeline-dialog";
import { PipelineMobile } from "./pipeline-mobile";
import { useIsPhone } from "@/components/use-is-phone";
import { PageHeader } from "@/components/page-header";
import type { CrmMember } from "@/components/member-picker";
import { contactTypeForPipeline, type ContactTypeLabels } from "@/lib/contact-type-labels";
import { useContactTypeLabels } from "@/components/contacts/use-contact-type-labels";
import { confirmAction, showProblem } from "@/components/ui/confirm";

/** Catálogo que devuelve `/api/pipelines` (ya filtrado por visibilidad). */
export type PipelineDefinitionDto = {
  id: string;
  key: string;
  name: string;
  ownerUserId: string | null;
  isSystem: boolean;
};

const VIEW_LABELS = { kanban: "Kanban", lista: "Lista", forecast: "Forecast" } as const;

async function fetchDefinitions(): Promise<{
  list: PipelineDefinitionDto[];
  ok: boolean;
}> {
  const res = await fetch("/api/pipelines").catch(() => null);
  const data = res?.ok
    ? ((await res.json().catch(() => null)) as { pipelines?: PipelineDefinitionDto[] } | null)
    : null;
  return {
    list: Array.isArray(data?.pipelines) ? data.pipelines : [],
    ok: Boolean(res?.ok && data),
  };
}

/** La URL manda: un link de búsqueda y una recarga deben abrir el mismo pipeline. */
function syncPipelineParam(key: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("pipeline", key);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export type BoardLead = {
  id: string;
  stageId: string;
  pipeline: PipelineKey;
  position: number;
  lastActivityAt: string | null;
  createdAt: string;
  qualifiedAt: string | null;
  channel: string;
  contact: {
    id: string;
    name: string;
    phone: string | null;
    notes: string | null;
    source: string | null;
    medium: string | null;
    mediumDetail: string | null;
    ficha: Record<string, unknown> | null;
    assignedUserId?: string | null;
    assignedUserName?: string | null;
    commissionRateBps: number | null;
    estimatedCommissionCents: number;
  };
  conversationId: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
  amountCents: number | null;
  currency: string | null;
  priority: PriorityValue | null;
};

const CHANNEL_FILTER_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp", instagram: "Instagram", messenger: "Messenger",
  tiktok: "TikTok", webchat: "Chat web", email: "Email",
  comments: "Comentarios", google_business: "Google Business",
};

export function PipelineClient({ role, userId }: { role: string; userId: string }) {
  const contactTypeLabels = useContactTypeLabels();
  const [pipeline, setPipeline] = useState<PipelineKey>(() => recall<{ key: PipelineKey }>("tablero")?.key || "prospectos");
  const [onlyUntouched, setOnlyUntouched] = useState(false);
  const [definitions, setDefinitions] = useRemembered<PipelineDefinitionDto[]>("pipelines", []);
  const [definitionsReady, setDefinitionsReady] = useState(false);
  const [definitionsError, setDefinitionsError] = useState(false);
  const [board, setBoard, known] = useRemembered<{ key: string; stages: StageDto[]; leads: BoardLead[] }>("tablero", { key: "", stages: [], leads: [] }, !onlyUntouched);
  const { stages, leads } = board;
  const setLeads = useCallback((next: BoardLead[] | ((current: BoardLead[]) => BoardLead[])) => setBoard((current) => ({ ...current, leads: typeof next === "function" ? next(current.leads) : next })), [setBoard]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadFailureDetail, setLoadFailureDetail] = useState("");
  const [currency, setCurrency] = useState("MXN");
  const [commissionRateBps, setCommissionRateBps] = useState(400);
  const [loaded, setLoaded] = useState(known);
  const [activeLead, setActiveLead] = useState<BoardLead | null>(null);
  const [managing, setManaging] = useState(false);
  const [nuevoAbierto, setNuevoAbierto] = useState(false);
  const [nuevoPipelineAbierto, setNuevoPipelineAbierto] = useState(false);
  /** Arrastre hacia una etapa perdida, esperando el motivo. */
  const [pendingLoss, setPendingLoss] = useState<{
    leadId: string;
    stageId: string;
    name: string;
  } | null>(null);
  /** Tarjeta cuyo monto se está capturando. */
  const [editandoMonto, setEditandoMonto] = useState<BoardLead | null>(null);
  /**
   * Trato abierto en el cajón. Se guarda el ID y no el objeto: así el cajón
   * lee siempre del tablero y refleja al instante lo que se cambie desde
   * dentro, en vez de enseñar una copia que envejece.
   */
  const [abiertoId, setAbiertoId] = useState<string | null>(null);
  const abierto = leads.find((l) => l.id === abiertoId) ?? null;

  // Filtros del tablero
  const [channelFilter, setChannelFilter] = useState("all");
  const [availableChannels, setAvailableChannels] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [view, setView] = useState<"kanban" | "lista" | "forecast">("kanban");
  const [advisorFilter, setAdvisorFilter] = useState("todos");
  const [advisors, setAdvisors] = useState<CrmMember[]>([]);
  const [sourceFilter, setSourceFilter] = useState("todos");
  const [ticketFilter, setTicketFilter] = useState("todos");
  const [pipelineMenuOpen, setPipelineMenuOpen] = useState(false);

  const selectedDefinition = definitions.find((def) => def.key === pipeline) ?? null;
  // El catálogo heredado solo cubre las claves del sistema; el nombre de un
  // pipeline propio siempre viene de la API.
  const namedDefinitions = useMemo(
    () => definitions.map((def) => ({ ...def, name: displayPipelineDefinitionLabel(def, contactTypeLabels) })),
    [definitions, contactTypeLabels]
  );
  const systemContactLabel = contactTypeLabels[contactTypeForPipeline(pipeline) ?? "prospecto"];
  const pipelineLabel = selectedDefinition?.isSystem
    ? systemContactLabel
    : selectedDefinition?.name ?? PIPELINE_LABELS[pipeline] ?? pipeline;
  const pipelineNoun =
    selectedDefinition && !selectedDefinition.isSystem
      ? selectedDefinition.name.toLowerCase()
      : systemContactLabel.toLowerCase() || PIPELINE_NOUNS[pipeline] || pipeline.toLowerCase();
  const pipelineItem = pipelineNoun.charAt(0).toUpperCase() + pipelineNoun.slice(1);

  const sensors = useSensors(
    // Ratón y dedo por separado: con `PointerSensor`, deslizar el dedo para
    // recorrer la lista levantaba la tarjeta en vez de desplazarla.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } })
  );
  const isPhone = useIsPhone();

  useEffect(() => {
    let alive = true;
    fetch("/api/members")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (alive) setAdvisors(data?.members ?? []); })
      .catch(() => null);
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const search = params.get("search");
    if (search) setQuery(search);
    setOnlyUntouched(params.get("sinSeguimiento") === "1");

    let alive = true;
    void fetchDefinitions().then(({ list, ok }) => {
      if (!alive) return;
      setDefinitions(list);
      setDefinitionsError(!ok);
      setDefinitionsReady(true);
      const requested = params.get("pipeline");
      const key = list.find((def) => def.key === requested)?.key ?? list[0]?.key ?? "prospectos";
      setPipeline(key);
      syncPipelineParam(key);
    });
    return () => { alive = false; };
  }, [setDefinitions]);

  // Leads filtrados por canal y fechas (client-side, preserva el DnD optimista)
  const filteredLeads = leads.filter((l) => {
    if (query.trim() && !`${l.contact.name} ${l.contact.phone ?? ""} ${l.contact.assignedUserName ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())) return false;
    if (channelFilter !== "all" && l.channel !== channelFilter) return false;
    if (dateFrom && l.createdAt.slice(0, 10) < dateFrom) return false;
    if (dateTo && l.createdAt.slice(0, 10) > dateTo) return false;
    if (advisorFilter !== "todos" && advisorOf(l, advisors) !== advisorFilter) return false;
    if (sourceFilter !== "todos" && sourceText(l) !== sourceFilter) return false;
    if (ticketFilter === "sin" && l.amountCents !== null) return false;
    if (ticketFilter === "con" && l.amountCents === null) return false;
    return true;
  });
  const listed = useProgressive(filteredLeads, 50);

  const pipelineTotal = leads.reduce((total, lead) => total + (lead.amountCents ?? 0), 0);
  const visitas = leads.filter((lead) => {
    const stage = stages.find((item) => item.id === lead.stageId);
    return stage?.name.toLowerCase().includes("visita");
  }).length;
  const ofertas = leads.filter((lead) => {
    const stage = stages.find((item) => item.id === lead.stageId);
    return stage?.name.toLowerCase().includes("negoci") || stage?.name.toLowerCase().includes("oferta");
  }).length;
  const ganados = leads.filter((lead) => stages.find((s) => s.id === lead.stageId)?.kind === "won").length;
  const comisiones = leads.reduce((total, lead) => {
    if (!canManageTeam(role)) return total + lead.contact.estimatedCommissionCents;
    const rate = lead.contact.commissionRateBps ?? commissionRateBps;
    return total + Math.round((lead.amountCents ?? 0) * rate / 10000);
  }, 0);
  const conversion = leads.length ? Math.round((ganados / leads.length) * 1000) / 10 : 0;
  const asesores = Array.from(new Set([
    ...advisors.map((member) => member.name || member.email),
    ...leads.map((lead) => advisorOf(lead, advisors)),
  ])).filter((name) => name !== "Sin asesor");
  const origenes = Array.from(new Set(leads.map(sourceText)));

  const refetch = useCallback(async () => {
    const params = new URLSearchParams({ pipeline });
    if (onlyUntouched) params.set("sinSeguimiento", "1");
    const res = await fetch(`/api/pipeline/board?${params}`).catch(() => null);
    if (!res?.ok) {
      // Sin esto el tablero se quedaba en blanco puro: ni columnas ni aviso.
      setLoadFailed(true);
      setLoadFailureDetail(await clientApiFailure(res, "/api/pipeline/board"));
      return;
    }
    const data = (await res.json()) as {
      stages: StageDto[];
      leads: BoardLead[];
      currency?: string;
      commissionRateBps?: number;
      availableChannels?: string[];
    };
    if (data.currency) setCurrency(data.currency);
    if (typeof data.commissionRateBps === "number") setCommissionRateBps(data.commissionRateBps);
    setAvailableChannels(Array.isArray(data.availableChannels) ? data.availableChannels : []);
    setBoard({ key: pipeline, stages: data.stages, leads: data.leads });
    setLoaded(true);
    setLoadFailed(false);
    setLoadFailureDetail("");
  }, [onlyUntouched, pipeline, setBoard]);

  useEffect(() => {
    // Esperamos al catálogo: así nunca pedimos una clave invisible (ni la
    // dibujamos como tablero vacío) antes de saber cuáles puede ver la sesión.
    if (definitionsReady) void refetch();
  }, [definitionsReady, refetch]);

  function onDragStart(event: DragStartEvent) {
    const lead = leads.find((l) => l.id === event.active.id);
    setActiveLead(lead ?? null);
  }

  async function moverLead(
    leadId: string,
    overStage: string,
    loss?: { reason: LossReason; note: string }
  ) {
    const position = leads.filter((l) => l.stageId === overStage).length;
    // Optimista + persistencia
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, stageId: overStage, position } : l))
    );
    await fetch(`/api/pipeline/leads/${leadId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        stageId: overStage,
        position,
        ...(loss
          ? { lossReason: loss.reason, ...(loss.note ? { lossNote: loss.note } : {}) }
          : {}),
      }),
    }).catch(() => null);
    void refetch();
  }

  async function guardarMonto(leadId: string, cents: number | null) {
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, amountCents: cents } : l))
    );
    await fetch(`/api/pipeline/leads/${leadId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      // Sin `stageId`: esto NO mueve la tarjeta, solo escribe el importe.
      body: JSON.stringify({ amountCents: cents }),
    }).catch(() => null);
    void refetch();
  }

  async function guardarComisionGeneral(percent: number) {
    const bps = Math.round(Math.max(0, Math.min(100, percent)) * 100);
    setCommissionRateBps(bps);
    await fetch("/api/settings/business", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ commissionRateBps: bps }),
    }).catch(() => null);
  }

  async function guardarPrioridad(leadId: string, priority: PriorityValue | null) {
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, priority } : l))
    );
    await fetch(`/api/pipeline/leads/${leadId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ priority }),
    }).catch(() => null);
    void refetch();
  }

  async function quitarLeadDelPipeline(leadId: string, clientName: string) {
    if (
      !(await confirmAction({ title: `¿Quitar la oportunidad de ${clientName} del Pipeline?`, description: "Su ficha de cliente y el historial se conservarán.", confirmLabel: "Quitar", tone: "danger" }))
    ) {
      return;
    }
    const response = await fetch(`/api/pipeline/leads/${leadId}`, { method: "DELETE" }).catch(
      () => null
    );
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      await showProblem(data?.error?.message ?? "No se pudo quitar la oportunidad del Pipeline.");
      return;
    }
    setAbiertoId(null);
    void refetch();
  }

  async function onDragEnd(event: DragEndEvent) {
    setActiveLead(null);
    const leadId = String(event.active.id);
    const overStage = event.over ? String(event.over.id) : null;
    if (!overStage) return;
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.stageId === overStage) return;

    // Perder un trato exige motivo. Se pregunta ANTES de mover: si el dueño
    // cancela, la tarjeta ni siquiera parpadea fuera de su columna.
    const destino = stages.find((s) => s.id === overStage);
    if (destino?.kind === "lost") {
      setPendingLoss({ leadId, stageId: overStage, name: lead.contact.name });
      return;
    }

    await moverLead(leadId, overStage);
  }

  /**
   * Cambiar de etapa desde el cajón. Entra por la MISMA puerta que el
   * arrastre: perder un trato exige motivo venga de donde venga, y duplicar
   * esa regla aquí sería tener dos sitios donde olvidarla.
   */
  function moverDesdeCajon(leadId: string, stageId: string) {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.stageId === stageId) return;
    const destino = stages.find((s) => s.id === stageId);
    if (destino?.kind === "lost") {
      setPendingLoss({ leadId, stageId, name: lead.contact.name });
      return;
    }
    void moverLead(leadId, stageId);
  }

  function seleccionarPipeline(next: PipelineKey) {
    if (next === pipeline) return;
    setPipeline(next);
    syncPipelineParam(next);
    setPipelineMenuOpen(false);
    setAbiertoId(null);
    setActiveLead(null);
    setPendingLoss(null);
    setEditandoMonto(null);
    setChannelFilter("all");
    setDateFrom("");
    setDateTo("");
    setAdvisorFilter("todos");
    setSourceFilter("todos");
    setTicketFilter("todos");
  }

  async function moverAlPipeline(lead: BoardLead, next: PipelineKey) {
    if (next === lead.pipeline) return;
    setAbiertoId(null);
    await fetch(`/api/pipeline/leads/${lead.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pipeline: next }),
    }).catch(() => null);
    seleccionarPipeline(next);
  }

  /** Tras crear un pipeline: refrescar el catálogo y dejarlo seleccionado. */
  async function refreshDefinitions(selectKey?: string) {
    const { list, ok } = await fetchDefinitions();
    setDefinitions(list);
    setDefinitionsError(!ok);
    setDefinitionsReady(true);
    if (selectKey && list.some((def) => def.key === selectKey)) {
      if (selectKey === pipeline) void refetch();
      else seleccionarPipeline(selectKey);
    } else {
      void refetch();
    }
  }

  function quitarSinSeguimiento() {
    setOnlyUntouched(false);
    const url = new URL(window.location.href);
    url.searchParams.delete("sinSeguimiento");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function limpiarFiltros() {
    setQuery("");
    setChannelFilter("all");
    setDateFrom("");
    setDateTo("");
    setAdvisorFilter("todos");
    setSourceFilter("todos");
    setTicketFilter("todos");
    setOnlyUntouched(false);
    // Se quitan también de la URL: si no, al recargar volverían.
    const url = new URL(window.location.href);
    url.searchParams.delete("search");
    url.searchParams.delete("sinSeguimiento");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  const hayFiltros = Boolean(
    query || channelFilter !== "all" || dateFrom || dateTo || advisorFilter !== "todos" ||
    sourceFilter !== "todos" || ticketFilter !== "todos" || onlyUntouched
  );

  // Los datos que se escriben (búsqueda y fechas) se quedan; lo elegido se quita.
  useTapAway(channelFilter !== "all" || advisorFilter !== "todos" || sourceFilter !== "todos" || ticketFilter !== "todos", () => {
    setChannelFilter("all"); setAdvisorFilter("todos"); setSourceFilter("todos"); setTicketFilter("todos");
  });

  const pipelineSelector = (
    <div className="relative z-20" data-pipeline-selector>
      <button
        id="pipeline-selector"
        type="button"
        aria-label="Seleccionar pipeline"
        aria-haspopup="menu"
        aria-expanded={pipelineMenuOpen}
        onClick={() => setPipelineMenuOpen((open) => !open)}
        className="inline-flex h-10 min-w-[152px] max-w-full items-center justify-between gap-3 rounded-full border border-border-strong bg-card px-4 text-sm font-semibold text-foreground shadow-sm sm:h-8 sm:px-3 sm:text-xs transition-colors hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft"
      >
        <span className="truncate">{pipelineLabel}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform", pipelineMenuOpen && "rotate-180")} aria-hidden />
      </button>
      {pipelineMenuOpen && (
        <div role="menu" aria-label="Pipelines disponibles" className="absolute left-0 top-full z-20 mt-2 min-w-[240px] overflow-hidden rounded-xl border bg-card p-1 shadow-pop">
          {definitions.map((def) => {
            const definitionLabel = displayPipelineDefinitionLabel(def, contactTypeLabels);
            return (
              <button
                key={def.id}
                type="button"
                role="menuitemradio"
                aria-checked={pipeline === def.key}
                onClick={() => {
                  seleccionarPipeline(def.key);
                  setPipelineMenuOpen(false);
                }}
                className="flex min-h-9 w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-sm text-foreground hover:bg-accent"
              >
                <span className="truncate">{definitionLabel}</span>
                <span className="flex shrink-0 items-center gap-2">
                  {def.ownerUserId === userId && (
                    <span className="text-[10px] font-medium text-brand-text">Tuyo</span>
                  )}
                  {pipeline === def.key && <Check className="h-4 w-4 text-success-text" aria-hidden />}
                </span>
              </button>
            );
          })}
          {!definitionsReady && (
            <p className="px-3 py-2 text-xs text-muted-foreground">Cargando pipelines…</p>
          )}
          {definitionsReady && definitions.length === 0 && (
            <div className="px-3 py-2">
              <p className="text-xs text-danger-text">
                {definitionsError
                  ? "No se pudieron cargar los pipelines."
                  : "No hay pipelines visibles."}
              </p>
              <button
                type="button"
                onClick={() => {
                  setPipelineMenuOpen(false);
                  void refreshDefinitions();
                }}
                className="mt-1 text-xs text-muted-foreground underline hover:text-foreground"
              >
                Reintentar
              </button>
            </div>
          )}
          <p className="border-t px-3 py-2 text-[11px] text-muted-foreground">
            {canManageTeam(role)
              ? "Ves todos los pipelines de la organización."
              : "Ves los pipelines del sistema y los que creas."}
          </p>
        </div>
      )}
    </div>
  );

  const emptyBoard = loadFailed ? (
    <LoadError
      message="No se pudo leer el pipeline."
      detail={`${loadFailureDetail || "El tablero no se pudo leer."} El detalle interno está en Ajustes → Diagnóstico.`}
      onRetry={() => void refetch()}
    />
  ) : !loaded ? (
    <Loading kind="board" className="p-4 sm:p-6" label="Cargando el pipeline…" />
  ) : (
    <p className="p-6 text-[13px] text-text-2">
      Esta organización aún no tiene etapas configuradas.
    </p>
  );

  return (
    <div className="flex h-full flex-col">
      {isPhone ? (
        <PipelineMobile
          title={`Pipeline · ${pipelineLabel}`}
          query={query}
          onQueryChange={setQuery}
          selector={pipelineSelector}
          stages={stages}
          leads={filteredLeads}
          currency={currency}
          stageDot={(stage) => stageStyle(stage).dot}
          describe={(lead) => ({
            source: sourceText(lead),
            property: interestProperty(lead),
            advisor: advisorOf(lead, advisors),
            followUp: followUpState(lead),
            followUpClass: INSIGHT_TONES[followUpTone(followUpState(lead))].chip,
          })}
          empty={emptyBoard}
          filterNotice={
            onlyUntouched
              ? "Solo sin actividad en 7 días o más"
              : hayFiltros && !query
                ? "Hay filtros activos"
                : null
          }
          onClearFilters={limpiarFiltros}
          canManage={canManageTeam(role)}
          onAdd={() => setNuevoAbierto(true)}
          onNewPipeline={() => setNuevoPipelineAbierto(true)}
          onManageStages={() => setManaging(true)}
          onOpen={(lead) => setAbiertoId(lead.id)}
          onMoveStage={moverDesdeCajon}
        />
      ) : (
      // Hasta que el navegador dice su tamaño, el teléfono no pinta los filtros.
      <div className={cn("flex min-h-0 flex-1 flex-col", isPhone === null && "max-md:invisible")}>
      <PageHeader
        module="Operación · Pipeline"
        title={`Pipeline comercial de ${pipelineLabel}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {pipelineSelector}
            <div className="flex items-center gap-1" role="group" aria-label="Vista del pipeline">
              <Button
                size="sm"
                variant="outline"
                aria-label={`Vista actual: ${VIEW_LABELS[view]}. Cambiar vista.`}
                title={`Cambiar vista (actual: ${VIEW_LABELS[view]})`}
                onClick={() => setView((current) => current === "kanban" ? "lista" : current === "lista" ? "forecast" : "kanban")}
              >
                <Repeat2 className="mr-1 h-4 w-4" aria-hidden />
                {VIEW_LABELS[view]}
              </Button>
            </div>
            <AddButton onClick={() => setNuevoAbierto(true)}>Agregar cliente</AddButton>
            {canManageTeam(role) && (
              <Button variant="outline" size="sm" onClick={() => setNuevoPipelineAbierto(true)}>
                <Plus className="h-4 w-4" /> Agregar pipeline
              </Button>
            )}
            {canManageTeam(role) && <Button variant="outline" size="sm" onClick={() => setManaging(true)}>
              <Settings2 className="h-4 w-4" /> Gestionar etapas
            </Button>}
          </div>
        }
      >
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {pipeline !== "renta" && <Badge variant="success">Venta de Inmuebles</Badge>}
          <Badge variant="outline">{formatMoneyCents(pipelineTotal, currency)} en juego</Badge>
        </div>
        <div className={cn("mt-3 grid gap-2", canManageTeam(role) ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          {canManageTeam(role) && <div className="space-y-1">
            <label className="text-xs text-muted-foreground" htmlFor="pipe-asesor">Asesor</label>
            <select id="pipe-asesor" value={advisorFilter} onChange={(e) => setAdvisorFilter(e.target.value)} className="h-9 w-full rounded-md border bg-card px-2 text-sm">
              <option value="todos">Todos los asesores</option>
              {asesores.map((asesor) => <option key={asesor} value={asesor}>{asesor}</option>)}
            </select>
          </div>}
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground" htmlFor="pipe-origen">Origen</label>
            <select id="pipe-origen" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="h-9 w-full rounded-md border bg-card px-2 text-sm">
              <option value="todos">Todos los orígenes</option>
              {origenes.map((origen) => <option key={origen} value={origen}>{origen}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground" htmlFor="pipe-ticket">Ticket</label>
            <select id="pipe-ticket" value={ticketFilter} onChange={(e) => setTicketFilter(e.target.value)} className="h-9 w-full rounded-md border bg-card px-2 text-sm">
              <option value="todos">Cualquier monto</option>
              <option value="con">Con monto</option>
              <option value="sin">Sin monto</option>
            </select>
          </div>
        </div>
        <CollapsibleSection title="Resumen del pipeline" storageKey="lumark.pipeline.summary" className="mt-3">
          <div data-pipeline-kpis className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Pipeline total</CardTitle></CardHeader>
              <CardContent><p className="text-xl font-bold tabular-nums">{formatMoneyCents(pipelineTotal, currency)}</p><p className="text-[11px] text-muted-foreground">{leads.length} {pipelineLabel.toLowerCase()}</p></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Citas esta semana</CardTitle></CardHeader>
              <CardContent><p className="text-xl font-bold tabular-nums">{visitas}</p><p className="text-[11px] text-muted-foreground">En etapa de visita</p></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Ofertas activas</CardTitle></CardHeader>
              <CardContent><p className="text-xl font-bold tabular-nums">{ofertas}</p><p className="text-[11px] text-muted-foreground">En negociación u oferta</p></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Comisiones estimadas</CardTitle></CardHeader>
              <CardContent>
                <p className="text-xl font-bold tabular-nums">{formatMoneyCents(comisiones, currency)}</p>
                {canManageTeam(role) && <label className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                  Honorario general
                  <input
                    aria-label="Honorario comercial general en porcentaje"
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    className="w-16 rounded-md border border-input bg-background px-1.5 py-0.5 text-[11px]"
                    value={(commissionRateBps / 100).toFixed(1).replace(/\.0$/, "")}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (Number.isFinite(value)) void guardarComisionGeneral(value);
                    }}
                  />
                  % · cada cliente puede tener el suyo
                </label>}
              </CardContent>
            </Card>
          </div>
        </CollapsibleSection>
        <DataFields className="mt-3 max-w-lg" columns={3} items={[
          { label: pipelineLabel, value: leads.length },
          { label: "Conversión", value: `${conversion}%` },
          { label: "Ponderado", value: formatMoneyCents(pipelineTotal, currency) },
        ]} />
        {onlyUntouched && (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-border bg-subtle px-3 py-2 text-xs text-text-2">
            <span>Filtro activo: prospectos sin actividad en 7 días o más</span>
            <button type="button" className="font-semibold underline" onClick={quitarSinSeguimiento}>Quitar filtro</button>
          </div>
        )}
        {/* Barra de filtros: canal + fechas */}
        <div className="mt-3 flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <Filter className="h-3.5 w-3.5 text-muted-foreground" />
          <Input aria-label="Buscar en el pipeline" placeholder="Buscar nombre o teléfono…" value={query} onChange={(event) => setQuery(event.target.value)} className="h-8 w-full text-xs sm:w-52" />
          <div className="flex flex-wrap gap-1">
            {[{ value: "all", label: "Todos" }, ...availableChannels.map((channel) => ({ value: channel, label: CHANNEL_FILTER_LABELS[channel] ?? channel }))].map((cf) => (
              <button
                key={cf.value}
                onClick={() => setChannelFilter(cf.value)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  channelFilter === cf.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border-strong text-muted-foreground hover:bg-accent"
                )}
              >
                {cf.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
            <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="Desde" className="h-8 w-36 text-xs" />
            <span className="text-xs text-muted-foreground">—</span>
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="Hasta" className="h-8 w-36 text-xs" />
            {hayFiltros && (
               <button
                onClick={limpiarFiltros}
                className="text-xs text-muted-foreground underline hover:text-foreground"
              >
                Limpiar
              </button>
            )}
          </div>
        </div>
      </PageHeader>

      {/* En escritorio el tablero queda acotado a la ventana: las tarjetas
          desplazan dentro de su etapa. En teléfono manda `PipelineMobile`. */}
      <div className={cn("flex min-h-0 flex-1 flex-col p-3 sm:p-4", view === "kanban" ? "overflow-hidden" : "overflow-auto")}>
      {view === "kanban" ? (
      <DndContext
        sensors={sensors}
          onDragStart={onDragStart}
          onDragEnd={(e) => void onDragEnd(e)}
        >
          <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto">
            {stages.length === 0 ? (
              emptyBoard
            ) : stages.map((stage) => (
              <div
                key={stage.id}
                className="min-h-0 shrink-0"
              >
                <StageColumn
                  stage={stage}
                  currency={currency}
                  onEditAmount={setEditandoMonto}
                  onOpen={(l) => setAbiertoId(l.id)}
                  leads={filteredLeads
                    .filter((l) => l.stageId === stage.id)
                    .sort((a, b) => a.position - b.position)}
                  className="h-full min-h-0 w-64"
                />
              </div>
            ))}
          </div>
          <DragOverlay>
            {activeLead ? (
              <LeadCard lead={activeLead} currency={currency} overlay />
            ) : null}
          </DragOverlay>
        </DndContext>
      ) : view === "lista" ? (
        <div data-pipeline-lista className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="kicker text-left">
              <tr>
                <th className="px-3 py-2 font-medium">{pipelineItem}</th>
                <th className="px-3 py-2 font-medium">Etapa</th>
                <th className="px-3 py-2 font-medium">Origen</th>
                <th className="px-3 py-2 font-medium">Asesor</th>
                <th className="px-3 py-2 font-medium">Monto</th>
                <th className="px-3 py-2 font-medium">Seguimiento</th>
              </tr>
            </thead>
            <tbody>
              {listed.visible.map((lead) => (
                <tr key={lead.id} className="cursor-pointer border-t" onClick={() => setAbiertoId(lead.id)}>
                  <td className="px-3 py-2">
                    <p className="font-medium">{lead.contact.name}</p>
                    <p className="text-xs text-muted-foreground">{formatPhone(lead.contact.phone)}</p>
                  </td>
                  <td className="px-3 py-2">{stages.find((s) => s.id === lead.stageId)?.name ?? "—"}</td>
                  <td className="px-3 py-2">{sourceText(lead)}</td>
                  <td className="px-3 py-2">{advisorOf(lead, advisors)}</td>
                  <td className="px-3 py-2 tabular-nums">{formatMoneyCents(lead.amountCents ?? 0, lead.currency ?? currency)}</td>
                  <td className="px-3 py-2"><Badge variant="outline" className={INSIGHT_TONES[followUpTone(followUpState(lead))].chip}>{followUpState(lead)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          {listed.more}
        </div>
      ) : (
        <div data-pipeline-forecast className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {stages.map((stage) => {
            const rows = filteredLeads.filter((lead) => lead.stageId === stage.id);
            const total = rows.reduce((sum, lead) => sum + (lead.amountCents ?? 0), 0);
            return (
              <Card key={stage.id} className={cn("border-t-4", stageStyle(stage).bar)}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <span className={cn("h-2 w-2 rounded-full", stageStyle(stage).dot)} aria-hidden="true" />
                    {stage.name}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xl font-bold tabular-nums">{formatMoneyCents(total, currency)}</p>
                  <p className="text-[11px] text-muted-foreground">{rows.length} {pipelineLabel.toLowerCase()}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
      </div>
      </div>
      )}

      {managing && (
        <StageManager
          stages={stages}
          pipeline={pipeline}
          pipelineLabel={pipelineLabel}
          onClose={() => setManaging(false)}
          onChanged={() => void refetch()}
        />
      )}

      {/* Va ANTES que los diálogos: con el mismo z-index, el que se pinta
          después queda encima, y el motivo de pérdida debe tapar al cajón. */}
      {abierto && (
        <LeadDrawer
          lead={abierto}
          stages={stages}
          pipelines={namedDefinitions}
          members={advisors}
          currency={currency}
          onClose={() => setAbiertoId(null)}
          onMoveStage={(stageId) => moverDesdeCajon(abierto.id, stageId)}
          onMovePipeline={(next) => void moverAlPipeline(abierto, next)}
          onAmount={(cents) => void guardarMonto(abierto.id, cents)}
          onPriority={(p) => void guardarPrioridad(abierto.id, p)}
          onArchive={() => quitarLeadDelPipeline(abierto.id, abierto.contact.name)}
        />
      )}

      {editandoMonto && (
        <AmountDialog
          leadName={editandoMonto.contact.name}
          currency={editandoMonto.currency ?? currency}
          amountCents={editandoMonto.amountCents}
          priority={editandoMonto.priority}
          onPriorityChange={(p) => {
            setEditandoMonto({ ...editandoMonto, priority: p });
            void guardarPrioridad(editandoMonto.id, p);
          }}
          onCancel={() => setEditandoMonto(null)}
          onSave={(cents) => {
            const leadId = editandoMonto.id;
            setEditandoMonto(null);
            void guardarMonto(leadId, cents);
          }}
        />
      )}

      {pendingLoss && (
        <LossReasonDialog
          leadName={pendingLoss.name}
          onCancel={() => setPendingLoss(null)}
          onConfirm={(reason, note) => {
            const { leadId, stageId } = pendingLoss;
            setPendingLoss(null);
            void moverLead(leadId, stageId, { reason, note });
          }}
        />
      )}

      {nuevoAbierto && (
        <NewLeadDialog
          stages={stages}
          pipeline={pipeline}
          currency={currency}
          noun={pipelineItem}
          onClose={() => setNuevoAbierto(false)}
          onCreated={() => {
            setNuevoAbierto(false);
            void refetch();
          }}
        />
      )}

      {nuevoPipelineAbierto && (
        <NewPipelineDialog
          onClose={() => setNuevoPipelineAbierto(false)}
          onCreated={(key) => {
            setNuevoPipelineAbierto(false);
            void refreshDefinitions(key);
          }}
        />
      )}
    </div>
  );
}

/**
 * Totales de una columna. Se calculan al pintar: un total guardado se
 * desincroniza en cuanto alguien mueve una tarjeta, y sumar unas decenas es
 * gratis. Todo en CENTAVOS enteros — el dinero jamás pasa por coma flotante.
 */
function totalesDeEtapa(leads: BoardLead[], businessCurrency: string) {
  let totalCents = 0;
  let sinMonto = 0;
  let otraMoneda = 0;

  for (const l of leads) {
    if (l.amountCents === null) {
      sinMonto++;
      continue;
    }
    if (!sumable({ amountCents: l.amountCents, currency: l.currency }, businessCurrency)) {
      otraMoneda++;
      continue;
    }
    totalCents += l.amountCents;
  }
  return { totalCents, sinMonto, otraMoneda };
}

function StageColumn({
  stage,
  leads,
  currency,
  onEditAmount,
  onOpen,
  className,
}: {
  stage: StageDto;
  leads: BoardLead[];
  currency: string;
  onEditAmount: (lead: BoardLead) => void;
  onOpen: (lead: BoardLead) => void;
  className?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const { visible, more } = useProgressive(leads, 15);
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex h-full min-w-0 flex-col rounded-lg border border-t-4 border-border-strong bg-subtle transition-[box-shadow,border-color] sm:shrink-0",
        stageStyle(stage).bar,
        isOver && "border-brand ring-[3px] ring-brand-soft",
        className
      )}
    >
      <div className="flex items-center justify-between px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-[13.5px] font-bold tracking-tight">
          <span className={cn("h-2 w-2 shrink-0 rounded-full", stageStyle(stage).dot)} aria-hidden="true" />
          {stage.kind === "won" && <Trophy className="h-3.5 w-3.5 text-primary" />}
          {stage.kind === "lost" && (
            <XCircle className="h-3.5 w-3.5 text-muted-foreground" />
          )}
          {stage.name}
        </span>
        <span className={cn("rounded-full border px-2 py-0.5 font-mono text-[11px]", stageStyle(stage).chip)}>
          {leads.length}
        </span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-2">
        {visible.map((lead) => (
          <DraggableLead
            key={lead.id}
            lead={lead}
            currency={currency}
            onEditAmount={onEditAmount}
            onOpen={onOpen}
          />
        ))}
        {more}
      </div>
      <StageFooter leads={leads} currency={currency} />
    </div>
  );
}

/** Cuánto dinero hay en esta etapa, y qué quedó fuera de la cuenta. */
function StageFooter({ leads, currency }: { leads: BoardLead[]; currency: string }) {
  const { totalCents, sinMonto, otraMoneda } = totalesDeEtapa(leads, currency);
  const conMonto = leads.length - sinMonto - otraMoneda;

  return (
    <div className="border-t px-3 py-2 text-[11px]">
      {conMonto === 0 ? (
        // Un "$0.00" aquí se lee como un error del sistema, no como un dato.
        <p className="text-muted-foreground">Sin montos capturados</p>
      ) : (
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-muted-foreground">
            Total{sinMonto > 0 ? ` · ${sinMonto} sin monto` : ""}
          </span>
          <span className="font-semibold tabular-nums">
            {formatMoneyCents(totalCents, currency)}
          </span>
        </div>
      )}
      {otraMoneda > 0 && (
        // Descartarlos en silencio haría que el total mintiera sin que nadie
        // pudiera notarlo.
        <p className="mt-0.5 text-warning-text">
          {otraMoneda} en otra moneda, fuera del total
        </p>
      )}
    </div>
  );
}

function DraggableLead({
  lead,
  currency,
  onEditAmount,
  onOpen,
}: {
  lead: BoardLead;
  currency: string;
  onEditAmount: (lead: BoardLead) => void;
  onOpen: (lead: BoardLead) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: lead.id,
  });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      // Abrir y arrastrar conviven porque el sensor solo activa el arrastre a
      // los 6 px de movimiento: un clic quieto nunca llega a ser un arrastre.
      // Los controles de dentro de la tarjeta cortan la propagación, para que
      // tocar "+ monto" no abra además el cajón.
      onClick={() => onOpen(lead)}
      // dnd-kit ya deja el nodo con `role="button"` y `tabIndex`, pero un div
      // no dispara `click` con el teclado: sin esto, el cajón sería alcanzable
      // solo con el ratón.
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(lead);
        }
      }}
      aria-label={`Abrir el trato de ${lead.contact.name}`}
      className={cn(isDragging && "opacity-40")}
    >
      <LeadCard lead={lead} currency={currency} onEditAmount={onEditAmount} />
    </div>
  );
}

function advisorOf(lead: BoardLead, members: readonly CrmMember[] = []): string {
  const assigned = members.find((member) => member.userId === lead.contact.assignedUserId);
  if (assigned) return assigned.name || assigned.email;
  if (lead.contact.assignedUserName) return lead.contact.assignedUserName;
  const ficha = lead.contact.ficha;
  if (!ficha) return "Sin asesor";
  for (const key of ["asesor", "advisor", "agente"]) {
    const value = ficha[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return "Sin asesor";
}

function stageStyle(stage: StageDto): { bar: string; chip: string; dot: string } {
  const name = stage.name.toLowerCase();
  if (stage.kind === "won") {
    return { bar: "border-t-success", chip: "bg-success-tint text-success-text border-success-soft", dot: "bg-success" };
  }
  if (stage.kind === "lost") {
    return { bar: "border-t-danger", chip: "bg-danger-tint text-danger-text border-danger-soft", dot: "bg-danger" };
  }
  if (name.includes("visita") || name.includes("cita")) {
    return { bar: "border-t-info", chip: "bg-info-tint text-brand-text border-info-soft", dot: "bg-info" };
  }
  if (name.includes("oferta") || name.includes("negoci")) {
    return { bar: "border-t-warning", chip: "bg-warning-tint text-warning-text border-warning-soft", dot: "bg-warning" };
  }
  if (name.includes("calific")) {
    return { bar: "border-t-brand", chip: "bg-brand-tint text-brand-text border-brand-soft", dot: "bg-brand" };
  }
  return { bar: "border-t-outline", chip: "bg-secondary text-text-2 border-border-strong", dot: "bg-outline" };
}

function followUpState(lead: BoardLead): string {
  const reference = lead.lastMessageAt ?? lead.lastActivityAt ?? lead.createdAt;
  const hours = (Date.now() - Date.parse(reference)) / 3_600_000;
  if (!Number.isFinite(hours)) return "Sin registro";
  if (hours <= 24) return "Al día";
  if (hours <= 72) return "Seguimiento pendiente";
  return "Atrasado";
}

const CHANNEL_COLORS: Record<string, string> = {
  whatsapp: "#25d366",
  messenger: "#0099ff",
  instagram: "#e1306c",
  tiktok: "var(--chart-1)",
};

function displayPipelineDefinitionLabel(
  definition: PipelineDefinitionDto,
  labels: ContactTypeLabels
): string {
  if (!definition.isSystem) return definition.name;
  return labels[contactTypeForPipeline(definition.key) ?? "prospecto"];
}

function channelColor(channel: string): string {
  return CHANNEL_COLORS[channel] ?? "var(--chart-5)";
}

function followUpTone(state: string): InsightTone {
  if (state === "Al día") return "positive";
  if (state === "Seguimiento pendiente") return "attention";
  if (state === "Atrasado") return "critical";
  return "neutral";
}

function sourceText(lead: BoardLead): string {
  const canal = CHANNEL_LABEL[lead.channel as Channel] ?? lead.channel;
  const source = isSourceValue(lead.contact.source)
    ? SOURCE_LABELS[lead.contact.source]
    : canal;
  const medium = mediumLabel(lead.contact.medium, lead.contact.mediumDetail);
  if (medium) return `${source} · ${medium}`;
  return isSourceValue(lead.contact.source) ? `${source} · ${canal}` : source;
}

function interestProperty(lead: BoardLead): string | null {
  const ficha = lead.contact.ficha;
  if (!ficha) return null;
  for (const key of ["inmueble", "propiedad", "property", "propiedadInteres"]) {
    const value = ficha[key];
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number") return String(value);
  }
  return null;
}

function LeadCard({
  lead,
  currency,
  overlay = false,
  onEditAmount,
}: {
  lead: BoardLead;
  currency: string;
  overlay?: boolean;
  onEditAmount?: (lead: BoardLead) => void;
}) {
  return (
    <div
      className={cn(
        "cursor-grab rounded-md border border-border-strong bg-card p-3 shadow-sm transition-shadow hover:shadow-md",
        overlay && "rotate-2 shadow-pop"
      )}
    >
      <div className="flex items-center gap-2.5">
        <ContactAvatar name={lead.contact.name} seed={lead.contact.id} size="sm" gendered />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-semibold">{lead.contact.name}</p>
            {lead.priority && <PriorityBadge value={lead.priority} />}
          </div>
          {lead.contact.assignedUserName && <p className="truncate text-[11px] text-brand-text">Responsable: {lead.contact.assignedUserName}</p>}
          <div className="flex items-center gap-1.5">
            {/* De qué canal vino el trato: se distingue de un vistazo al
                recorrer la columna, sin abrir cada cajón. */}
            <Badge
              variant="outline"
              className="gap-1 text-[10px]"
              style={{ color: channelColor(lead.channel), borderColor: channelColor(lead.channel) }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: channelColor(lead.channel) }} aria-hidden />
              {CHANNEL_LABEL[lead.channel as Channel] ?? lead.channel}
            </Badge>
            <p className="truncate text-[11px] text-muted-foreground">
              {lead.lastActivityAt
                ? `Actividad: ${formatTime(lead.lastActivityAt)}`
                : "Sin actividad"}
            </p>
          </div>
        </div>
        {lead.conversationId && (
          <Link
            href={`/inbox?contact=${lead.contact.id}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            aria-label="Abrir conversación"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <MessageSquareText className="h-4 w-4" />
          </Link>
        )}
      </div>
      <dl data-lead-extra className="mt-2 space-y-1 text-[11px] text-muted-foreground">
        <div className="flex items-center justify-between gap-2">
          <dt className="sr-only">Teléfono</dt>
          <dd className="truncate tabular-nums">{formatPhone(lead.contact.phone)}</dd>
          {lead.unreadCount > 0 && (
            <dd>
              <Badge variant="success">{lead.unreadCount} sin leer</Badge>
            </dd>
          )}
        </div>
        <div>
          <dt className="sr-only">Origen</dt>
          <dd className="truncate">{sourceText(lead)}</dd>
        </div>
        {interestProperty(lead) && (
          <div>
            <dt className="sr-only">Propiedad de interés</dt>
            <dd className="truncate">{interestProperty(lead)}</dd>
          </div>
        )}
        <div>
          <dt className="sr-only">Último contacto</dt>
          <dd className="tabular-nums">
            {lead.lastMessageAt || lead.lastActivityAt
              ? `Último contacto: ${formatTime(lead.lastMessageAt ?? lead.lastActivityAt ?? "")}`
              : "Último contacto: sin registro"}
          </dd>
        </div>
        <div>
          <dt className="sr-only">Creado</dt>
          <dd className="tabular-nums">Alta: {formatTime(lead.createdAt)}</dd>
        </div>
        {lead.qualifiedAt && (
          <div>
            <dt className="sr-only">Calificación</dt>
            <dd className="tabular-nums">Calificado: {formatTime(lead.qualifiedAt)}</dd>
          </div>
        )}
        <div>
          <dt className="sr-only">Seguimiento</dt>
          <dd>
            <Badge
              variant="outline"
              data-followup={followUpState(lead)}
              className={cn(INSIGHT_TONES[followUpTone(followUpState(lead))].chip)}
            >
              {followUpState(lead)}
            </Badge>
          </dd>
        </div>
      </dl>
      {!overlay && onEditAmount && (
        <button
          // `stopPropagation` en pointerdown: sin esto, tocar el monto empieza
          // un arrastre y el diálogo nunca abre.
          onPointerDown={(e) => e.stopPropagation()}
          // También en `click`: sin esto, tocar el monto abriría además el
          // cajón, porque el evento sigue subiendo hasta la tarjeta.
          onClick={(e) => {
            e.stopPropagation();
            onEditAmount(lead);
          }}
          className={cn(
            "mt-1.5 w-full rounded px-1 py-0.5 text-right text-xs tabular-nums hover:bg-accent",
            lead.amountCents === null
              ? "text-text-3"
              : "font-semibold text-foreground"
          )}
        >
          {lead.amountCents === null
            ? "+ monto"
            : formatMoneyCents(lead.amountCents, lead.currency ?? currency)}
        </button>
      )}
      {overlay && lead.amountCents !== null && (
        <p className="mt-1.5 text-right text-xs font-semibold tabular-nums">
          {formatMoneyCents(lead.amountCents, lead.currency ?? currency)}
        </p>
      )}
    </div>
  );
}
