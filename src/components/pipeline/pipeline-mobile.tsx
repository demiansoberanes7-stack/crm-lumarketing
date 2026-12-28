"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, MessageSquareText, MoreHorizontal, Phone } from "lucide-react";
import type { StageDto } from "@/lib/types";
import { formatMoneyCents, sumable } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useTapAway } from "@/lib/use-tap-away";
import { ContactAvatar } from "@/components/avatar";
import { AddButton } from "@/components/ui/add-button";
import { useProgressive } from "@/components/ui/progressive-list";
import { Button } from "@/components/ui/button";
import { ModuleSearch } from "@/components/module-search";
import { PhoneOptions } from "@/components/phone-options";
import { formatTime } from "@/components/inbox/helpers";
import { PriorityBadge } from "./priority-picker";
import type { BoardLead } from "./pipeline-client";

type LeadSummary = {
  source: string;
  property: string | null;
  advisor: string;
  followUp: string;
  followUpClass: string;
};

/**
 * El pipeline en el teléfono: una lista por etapa, con el buscador a la vista.
 *
 * Un tablero de columnas no cabe en 390 px y arrastrar con el dedo compite con
 * desplazar la pantalla. Aquí se entra viendo TODAS las oportunidades, los
 * chips de «Opciones» enfocan una etapa y cada tarjeta se mueve con su selector.
 */
export function PipelineMobile({
  title,
  query,
  onQueryChange,
  selector,
  stages,
  leads,
  currency,
  stageDot,
  describe,
  empty,
  filterNotice,
  onClearFilters,
  canManage,
  onAdd,
  onNewPipeline,
  onManageStages,
  onOpen,
  onMoveStage,
}: {
  title: string;
  query: string;
  onQueryChange: (query: string) => void;
  selector: ReactNode;
  stages: StageDto[];
  leads: BoardLead[];
  currency: string;
  stageDot: (stage: StageDto) => string;
  describe: (lead: BoardLead) => LeadSummary;
  /** Qué mostrar sin etapas: error de carga o tablero sin configurar. */
  empty: ReactNode;
  /** Un enlace del Dashboard o del buscador puede llegar con filtro puesto. */
  filterNotice: string | null;
  onClearFilters: () => void;
  canManage: boolean;
  onAdd: () => void;
  onNewPipeline: () => void;
  onManageStages: () => void;
  onOpen: (lead: BoardLead) => void;
  onMoveStage: (leadId: string, stageId: string) => void;
}) {
  const [stageId, setStageId] = useState<string | null>(null);
  useTapAway(stageId !== null, () => setStageId(null));
  const [menuOpen, setMenuOpen] = useState(false);

  // Cambiar de pipeline cambia las etapas: la elegida puede ya no existir.
  useEffect(() => {
    if (stageId && !stages.some((stage) => stage.id === stageId)) setStageId(null);
  }, [stageId, stages]);

  const groups = stages.map((stage) => ({
    stage,
    leads: leads.filter((lead) => lead.stageId === stage.id).sort((a, b) => a.position - b.position),
  }));
  const visible = stageId
    ? groups.filter((group) => group.stage.id === stageId)
    : groups.filter((group) => group.leads.length > 0);
  const total = (rows: BoardLead[]) =>
    rows.reduce((sum, lead) => (sumable(lead, currency) ? sum + (lead.amountCents ?? 0) : sum), 0);

  return (
    <div data-pipeline-mobile className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <header className="border-b bg-background px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="min-w-0 truncate text-[19px] font-semibold leading-tight tracking-[-0.02em]">{title}</h1>
          <AddButton onClick={onAdd} data-add-short className="ml-auto h-11">Agregar cliente</AddButton>
          <PhoneOptions active={stageId !== null} />
        </div>
        <div data-phone-extra className="mt-3 flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">{selector}</div>
          {canManage && (
            <div className="relative">
              <Button
                variant="outline"
                size="icon"
                className="h-10 w-10"
                aria-label="Más opciones del pipeline"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden />
              </Button>
              {menuOpen && (
                <>
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label="Cerrar opciones"
                    className="fixed inset-0 z-30 cursor-default"
                    onClick={() => setMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-full z-40 mt-2 w-52 rounded-xl border bg-card p-1 shadow-pop">
                    {[
                      { label: "Gestionar etapas", run: onManageStages },
                      { label: "Agregar pipeline", run: onNewPipeline },
                    ].map((option) => (
                      <button
                        key={option.label}
                        type="button"
                        className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-accent"
                        onClick={() => {
                          setMenuOpen(false);
                          option.run();
                        }}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
        <p data-phone-extra className="mt-3 text-sm text-text-2">
          <span className="text-lg font-semibold tabular-nums text-foreground">{formatMoneyCents(total(leads), currency)}</span>
          {" "}en {leads.length} {leads.length === 1 ? "oportunidad" : "oportunidades"}
        </p>
        <ModuleSearch className="mt-3" value={query} onChange={onQueryChange} placeholder="Buscar nombre, teléfono o asesor…" resultCount={leads.length} />
        {filterNotice && (
          <p role="status" className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-subtle px-3 py-1 text-xs text-text-2">
            <span className="min-w-0 break-words">{filterNotice}</span>
            <button type="button" className="min-h-9 shrink-0 font-semibold underline" onClick={onClearFilters}>
              Ver todo
            </button>
          </p>
        )}
      </header>

      {stages.length === 0 ? (
        empty
      ) : (
        <>
          <div
            role="group"
            data-phone-extra
            data-swipe-tabs
            aria-label="Etapas del pipeline"
            className="no-scrollbar sticky top-0 z-10 flex gap-2 overflow-x-auto overscroll-x-contain border-b bg-app px-4 py-2"
          >
            <StageChip label="Todas" count={leads.length} active={stageId === null} onSelect={() => setStageId(null)} />
            {groups.map(({ stage, leads: rows }) => (
              <StageChip
                key={stage.id}
                label={stage.name}
                count={rows.length}
                dot={stageDot(stage)}
                active={stageId === stage.id}
                onSelect={() => setStageId(stage.id)}
              />
            ))}
          </div>

          <div className="space-y-5 px-4 pt-4">
            {visible.length === 0 && (
              <p className="py-10 text-center text-sm text-text-2">{query ? `Ninguna oportunidad coincide con «${query}».` : "Aún no hay oportunidades en este pipeline."}</p>
            )}
            {visible.map(({ stage, leads: rows }) => (
              <section key={stage.id} aria-label={stage.name}>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", stageDot(stage))} aria-hidden />
                    {stage.name}
                  </h2>
                  {rows.length > 0 && (
                    <span className="shrink-0 text-xs tabular-nums text-text-2">{formatMoneyCents(total(rows), currency)}</span>
                  )}
                </div>
                {rows.length === 0 ? (
                  <p className="rounded-xl border border-dashed py-8 text-center text-sm text-text-2">Nadie en esta etapa.</p>
                ) : (
                  <ProgressiveLeads rows={rows} render={(lead) => (
                    <MobileLead
                      key={lead.id}
                      lead={lead}
                      currency={currency}
                      summary={describe(lead)}
                      stages={stages}
                      onOpen={() => onOpen(lead)}
                      onMoveStage={(next) => onMoveStage(lead.id, next)}
                    />
                  )} />
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ProgressiveLeads({ rows, render }: { rows: BoardLead[]; render: (lead: BoardLead) => React.ReactNode }) {
  const { visible, more } = useProgressive(rows, 30);
  return <><ul className="space-y-2">{visible.map(render)}</ul>{more}</>;
}

function StageChip({ label, count, dot, active, onSelect }: {
  label: string;
  count: number;
  dot?: string;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={(event) => {
        onSelect();
        event.currentTarget.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }}
      className={cn(
        "inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-medium",
        active ? "border-foreground bg-foreground text-background" : "border-border-strong bg-card text-text-2"
      )}
    >
      {dot && <span className={cn("h-2 w-2 rounded-full", dot)} aria-hidden />}
      {label}
      <span className="tabular-nums opacity-70">{count}</span>
    </button>
  );
}

function MobileLead({ lead, currency, summary, stages, onOpen, onMoveStage }: {
  lead: BoardLead;
  currency: string;
  summary: LeadSummary;
  stages: StageDto[];
  onOpen: () => void;
  onMoveStage: (stageId: string) => void;
}) {
  const lastTouch = lead.lastMessageAt ?? lead.lastActivityAt;
  return (
    <li className="rounded-xl border bg-card shadow-sm">
      <button type="button" onClick={onOpen} aria-label={`Abrir el trato de ${lead.contact.name}`} className="flex w-full items-start gap-3 p-3 text-left">
        <ContactAvatar name={lead.contact.name} seed={lead.contact.id} size="md" gendered />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[15px] font-semibold leading-snug">{lead.contact.name}</span>
          <span className="mt-0.5 block break-words text-[13px] text-text-2">{summary.property ?? summary.source}</span>
          <span className="mt-0.5 block text-[13px] text-text-2">
            {summary.advisor}{lastTouch ? ` · ${formatTime(lastTouch)}` : ""}
          </span>
          <span className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", summary.followUpClass)}>{summary.followUp}</span>
            {lead.priority && <PriorityBadge value={lead.priority} />}
            {lead.unreadCount > 0 && (
              <span className="rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-brand-fg">{lead.unreadCount} sin leer</span>
            )}
          </span>
        </span>
        <span className={cn("shrink-0 text-sm tabular-nums", lead.amountCents === null ? "text-text-2" : "font-semibold")}>
          {lead.amountCents === null ? "Sin monto" : formatMoneyCents(lead.amountCents, lead.currency ?? currency)}
        </span>
      </button>
      <div className="flex items-center gap-1 border-t py-1 pl-3 pr-1">
        <label className="relative flex min-w-0 flex-1 items-center">
          <span className="sr-only">Etapa de {lead.contact.name}</span>
          <select
            value={lead.stageId}
            onChange={(event) => onMoveStage(event.target.value)}
            className="h-10 w-full truncate border-0 bg-transparent bg-none text-[13px] font-medium"
          >
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>{stage.name}</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 h-4 w-4 text-text-2" aria-hidden />
        </label>
        {lead.contact.phone && (
          <a href={`tel:+${lead.contact.phone.replace(/\D/g, "")}`} aria-label={`Llamar a ${lead.contact.name}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-2 hover:bg-accent">
            <Phone className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </a>
        )}
        {lead.conversationId && (
          <Link href={`/inbox?contact=${lead.contact.id}`} aria-label={`Abrir conversación con ${lead.contact.name}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-2 hover:bg-accent">
            <MessageSquareText className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </Link>
        )}
      </div>
    </li>
  );
}
