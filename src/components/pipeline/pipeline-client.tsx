"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { MessageSquareText, Settings2, Trophy, XCircle, Calendar, Filter, Plus } from "lucide-react";
import type { LossReason, PriorityValue, StageDto } from "@/lib/types";
import { formatMoneyCents, sumable } from "@/lib/money";
import { ApiError, apiRequest } from "@/lib/crm/property-api";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { cn } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatTime } from "@/components/inbox/helpers";
import { StageManager } from "./stage-manager";
import { LossReasonDialog } from "./loss-reason-dialog";
import { AmountDialog } from "./amount-dialog";
import { PriorityBadge } from "./priority-picker";
import { LeadDrawer } from "./lead-drawer";
import { NewLeadDialog } from "./new-lead-dialog";
import { PageHeader } from "@/components/page-header";

export type BoardLead = {
  id: string;
  stageId: string;
  position: number;
  lastActivityAt: string | null;
  createdAt: string;
  channel: string;
  contact: { id: string; name: string; phone: string | null };
  conversationId: string | null;
  amountCents: number | null;
  currency: string | null;
  priority: PriorityValue | null;
};

const CHANNEL_FILTERS = [
  { value: "all", label: "Todos" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "instagram", label: "Instagram" },
  { value: "messenger", label: "Messenger" },
  { value: "tiktok", label: "TikTok" },
] as const;

const STAGE_ACCENTS: Record<string, string> = {
  nuevo: "var(--chart-6)",
  contactado: "var(--chart-1)",
  visita_agendada: "var(--chart-4)",
  visita_realizada: "var(--chart-2)",
  oferta: "var(--chart-3)",
  cerrado_ganado: "var(--success)",
  perdido: "var(--danger)",
};

function stageAccent(stage: StageDto): string {
  return STAGE_ACCENTS[stage.stageKey ?? ""] ?? (
    stage.kind === "won" ? "var(--success)" : stage.kind === "lost" ? "var(--danger)" : "var(--accent)"
  );
}

export function PipelineClient({ canManageStages }: { canManageStages: boolean }) {
  const [stages, setStages] = useState<StageDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [currency, setCurrency] = useState("MXN");
  const [leads, setLeads] = useState<BoardLead[]>([]);
  const [activeLead, setActiveLead] = useState<BoardLead | null>(null);
  const [managing, setManaging] = useState(false);
  const [nuevoAbierto, setNuevoAbierto] = useState(false);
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
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  // Leads filtrados por canal y fechas (client-side, preserva el DnD optimista)
  const filteredLeads = leads.filter((l) => {
    if (channelFilter !== "all" && l.channel !== channelFilter) return false;
    if (dateFrom && l.createdAt.slice(0, 10) < dateFrom) return false;
    if (dateTo && l.createdAt.slice(0, 10) > dateTo) return false;
    return true;
  });

  const refetch = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/pipeline/board").catch(() => null);
    if (!res?.ok) {
      // Sin esto el tablero se quedaba en blanco puro: ni columnas ni aviso.
      setLoadFailed(true);
      setLoading(false);
      return;
    }
    const data = (await res.json()) as {
      stages: StageDto[];
      leads: BoardLead[];
      currency?: string;
    };
    if (data.currency) setCurrency(data.currency);
    setStages(data.stages);
    setLeads(data.leads);
    setLoadFailed(false);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  function onDragStart(event: DragStartEvent) {
    const lead = leads.find((l) => l.id === event.active.id);
    setActiveLead(lead ?? null);
  }

  /** Optimista sólo mientras espera: ante cualquier error recarga el dato real. */
  async function actualizarLead(
    leadId: string,
    patch: Record<string, unknown>,
    optimistic: (lead: BoardLead) => BoardLead
  ): Promise<boolean> {
    setActionError(null);
    setLeads((prev) => prev.map((lead) => lead.id === leadId ? optimistic(lead) : lead));
    try {
      await apiRequest(`/api/pipeline/leads/${encodeURIComponent(leadId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      await refetch();
      return true;
    } catch (cause) {
      setActionError(
        cause instanceof ApiError
          ? cause.message
          : "No se pudo guardar el cambio. Revisa tu conexión e inténtalo de nuevo."
      );
      await refetch();
      return false;
    }
  }

  function moverLead(
    leadId: string,
    overStage: string,
    loss?: { reason: LossReason; note: string }
  ) {
    const position = leads.filter((l) => l.stageId === overStage).length;
    return actualizarLead(leadId, {
      stageId: overStage,
      position,
      ...(loss
        ? { lossReason: loss.reason, ...(loss.note ? { lossNote: loss.note } : {}) }
        : {}),
    }, (item) => ({ ...item, stageId: overStage, position }));
  }

  function guardarMonto(leadId: string, cents: number | null) {
    // Sin `stageId`: esto NO mueve la tarjeta, solo escribe el importe.
    return actualizarLead(leadId, { amountCents: cents }, (lead) => ({ ...lead, amountCents: cents }));
  }

  function guardarPrioridad(leadId: string, priority: PriorityValue | null) {
    return actualizarLead(leadId, { priority }, (lead) => ({ ...lead, priority }));
  }

  async function quitarLeadDelPipeline(leadId: string, clientName: string) {
    if (
      !window.confirm(
        `¿Quitar la oportunidad de ${clientName} del Pipeline? Su ficha de cliente y el historial se conservarán.`
      )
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
      window.alert(data?.error?.message ?? "No se pudo quitar la oportunidad del Pipeline.");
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

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Comercial · Pipeline"
        title="Pipeline"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setNuevoAbierto(true)}>
              <Plus className="h-4 w-4" /> Nuevo prospecto
            </Button>
            {canManageStages && (
              <Button variant="outline" size="sm" onClick={() => setManaging(true)}>
                <Settings2 className="h-4 w-4" /> Gestionar etapas
              </Button>
            )}
          </div>
        }
      >
        {/* Barra de filtros: canal + fechas */}
        <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3 lg:flex-row lg:flex-wrap lg:items-center">
          <div className="flex items-center gap-2 text-xs font-semibold text-text-2"><Filter className="h-3.5 w-3.5 text-text-3" aria-hidden="true" />Canal</div>
          <div className="flex flex-wrap gap-1.5">
            {CHANNEL_FILTERS.map((cf) => (
              <button
                key={cf.value}
                type="button"
                aria-pressed={channelFilter === cf.value}
                onClick={() => setChannelFilter(cf.value)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  channelFilter === cf.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border-strong bg-card text-text-2 hover:bg-hover hover:text-foreground"
                )}
              >
                {cf.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 lg:ml-auto">
            <Calendar className="h-3.5 w-3.5 text-text-3" aria-hidden="true" />
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Desde"
              className="h-9 w-full text-xs sm:w-36"
            />
            <span className="text-xs text-text-3">—</span>
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Hasta"
              className="h-9 w-full text-xs sm:w-36"
            />
            {(channelFilter !== "all" || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => { setChannelFilter("all"); setDateFrom(""); setDateTo(""); }}
                className="rounded px-1 py-1 text-xs font-semibold text-text-2 underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Limpiar
              </button>
            )}
          </div>
        </div>
      </PageHeader>

      {actionError && (
        <div role="alert" className="mx-4 mt-3 flex items-start gap-2.5 rounded-xl border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text sm:mx-6">
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-danger" aria-hidden="true" />
          {actionError}
        </div>
      )}

      {/* El tablero se arrastra en horizontal; en el teléfono cada columna
          se detiene en su sitio (snap) para no quedar a medio camino. */}
      <div className="flex-1 snap-x snap-mandatory overflow-x-auto p-3 sm:snap-none sm:p-4">
        <DndContext
          sensors={sensors}
          onDragStart={onDragStart}
          onDragEnd={(e) => void onDragEnd(e)}
        >
          <div className="flex h-full gap-3">
            {loading && stages.length === 0 ? (
              <div className="flex h-full gap-3" aria-busy="true" aria-label="Cargando pipeline">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="h-full w-72 shrink-0 overflow-hidden rounded-xl border border-border bg-subtle">
                    <div className="border-t-[3px] border-border bg-card p-4"><div className="ui-skeleton h-4 w-2/5" /><div className="ui-skeleton mt-2 h-3 w-1/3" /></div>
                    <div className="space-y-3 p-3"><div className="ui-skeleton h-24 w-full" /><div className="ui-skeleton h-24 w-full" /></div>
                  </div>
                ))}
              </div>
            ) : stages.length === 0 ? (
              loadFailed ? (
                <LoadError
                  message="No se pudo leer el pipeline."
                  detail="El tablero no está vacío: no se pudo leer. Reintenta y, si sigue, avisa."
                  onRetry={() => void refetch()}
                />
              ) : (
                <div className="ui-empty m-1 min-w-[280px] flex-1"><p className="text-sm font-medium text-foreground">Esta organización aún no tiene etapas configuradas.</p><p className="mt-1 text-xs text-text-3">Gestiona las etapas para comenzar a registrar oportunidades.</p></div>
              )
            ) : stages.map((stage) => (
              <StageColumn
                key={stage.id}
                stage={stage}
                currency={currency}
                onEditAmount={setEditandoMonto}
                onOpen={(l) => setAbiertoId(l.id)}
                leads={filteredLeads
                  .filter((l) => l.stageId === stage.id)
                  .sort((a, b) => a.position - b.position)}
              />
            ))}
          </div>
          <DragOverlay>
            {activeLead ? (
              <LeadCard lead={activeLead} currency={currency} overlay />
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>

      {managing && canManageStages && (
        <StageManager
          stages={stages}
          pipelineKey="inmobiliario"
          canManage={canManageStages}
          onClose={() => setManaging(false)}
          onChanged={() => refetch()}
        />
      )}

      {/* Va ANTES que los diálogos: con el mismo z-index, el que se pinta
          después queda encima, y el motivo de pérdida debe tapar al cajón. */}
      {abierto && (
        <LeadDrawer
          lead={abierto}
          stages={stages}
          currency={currency}
          onClose={() => setAbiertoId(null)}
          onMoveStage={(stageId) => moverDesdeCajon(abierto.id, stageId)}
          onAmount={(cents) => guardarMonto(abierto.id, cents)}
          onPriority={(p) => guardarPrioridad(abierto.id, p)}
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
            return guardarPrioridad(editandoMonto.id, p);
          }}
          onCancel={() => setEditandoMonto(null)}
          onSave={async (cents) => {
            const saved = await guardarMonto(editandoMonto.id, cents);
            if (saved) setEditandoMonto(null);
            return saved;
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
          currency={currency}
          onClose={() => setNuevoAbierto(false)}
          onCreated={() => {
            setNuevoAbierto(false);
            void refetch();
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
}: {
  stage: StageDto;
  leads: BoardLead[];
  currency: string;
  onEditAmount: (lead: BoardLead) => void;
  onOpen: (lead: BoardLead) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const accent = stageAccent(stage);
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex h-full min-h-[420px] w-72 shrink-0 snap-start flex-col overflow-hidden rounded-xl border bg-subtle shadow-xs transition-[border-color,box-shadow,background-color]",
        isOver ? "border-primary bg-primary-tint ring-[3px] ring-primary-soft" : "border-border"
      )}
    >
      <header className="shrink-0 border-t-[3px] px-3 py-3" style={{ borderTopColor: accent, backgroundColor: `color-mix(in srgb, ${accent} 9%, var(--bg))` }}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-bold tracking-tight text-foreground">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />
            {stage.kind === "won" && <Trophy className="h-3.5 w-3.5 shrink-0 text-success-text" aria-hidden="true" />}
            {stage.kind === "lost" && <XCircle className="h-3.5 w-3.5 shrink-0 text-danger-text" aria-hidden="true" />}
            <span className="truncate">{stage.name}</span>
          </span>
          <span className="shrink-0 rounded-full border border-border bg-card px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-text-2">{leads.length}</span>
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5">
        {leads.length === 0 ? (
          <div className={cn("flex h-28 flex-col items-center justify-center rounded-lg border border-dashed px-4 text-center", isOver ? "border-primary bg-card text-primary-text" : "border-border-strong bg-card text-text-3")}>
            <p className="text-xs font-medium">{isOver ? "Suelta para mover el trato" : "Sin tratos"}</p>
            <p className="mt-1 text-[11px] text-text-3">{isOver ? "Se moverá a esta etapa" : "Arrastra una tarjeta aquí"}</p>
          </div>
        ) : leads.map((lead) => (
          <DraggableLead
            key={lead.id}
            lead={lead}
            currency={currency}
            onEditAmount={onEditAmount}
            onOpen={onOpen}
          />
        ))}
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
    <div className="shrink-0 border-t border-border bg-card px-3 py-2.5 text-[11px]">
      {conMonto === 0 ? (
        // Un "$0.00" aquí se lee como un error del sistema, no como un dato.
        <p className="text-text-3">Sin montos capturados</p>
      ) : (
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-text-3">
            Total{sinMonto > 0 ? ` · ${sinMonto} sin monto` : ""}
          </span>
          <span className="font-semibold tabular-nums text-foreground">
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
      className={cn(
        "cursor-grab rounded-xl transition-[opacity,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-subtle active:cursor-grabbing",
        isDragging && "opacity-40"
      )}
    >
      <LeadCard lead={lead} currency={currency} onEditAmount={onEditAmount} />
    </div>
  );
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
        "cursor-grab rounded-xl border border-border bg-card p-3 shadow-xs transition-[border-color,box-shadow,transform] hover:border-border-strong hover:shadow-sm",
        overlay && "rotate-2 border-primary-soft shadow-pop"
      )}
    >
      <div className="flex items-center gap-2.5">
        <ContactAvatar name={lead.contact.name} seed={lead.contact.id} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-semibold">{lead.contact.name}</p>
            {lead.priority && <PriorityBadge value={lead.priority} />}
          </div>
          <div className="flex items-center gap-1.5">
            {/* De qué canal vino el trato: se distingue de un vistazo al
                recorrer la columna, sin abrir cada cajón. */}
            <Badge variant="outline" className="text-[10px]">
              {CHANNEL_LABEL[lead.channel as Channel] ?? lead.channel}
            </Badge>
            <p className="truncate text-[11px] text-text-3">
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
            className="rounded-md p-1 text-text-3 transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MessageSquareText className="h-4 w-4" />
          </Link>
        )}
      </div>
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
            "mt-2 w-full rounded-md px-1 py-1 text-right text-xs tabular-nums transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
