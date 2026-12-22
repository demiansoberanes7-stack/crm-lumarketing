import React from 'react';
import {
  ArrowRightLeft,
  Building,
  CalendarClock,
  Loader2,
  Mars,
  Phone,
  UserRound,
  UserCheck,
  Venus,
} from 'lucide-react';
import type { Advisor, Lead, PipelineStage, Property } from '@/types/crm';
import { formatMoney } from '@/lib/crm/property-mapping';
import { inferGenderFromName } from '@/lib/crm/name-gender';
import { StatusBadge } from './StatusBadge';

export interface LeadCardConfig {
  showAvatar?: boolean;
  showPhone?: boolean;
  showProperty?: boolean;
  showAdvisor?: boolean;
  showLastContact?: boolean;
  showPotentialValue?: boolean;
  showFollowUp?: boolean;
}

export const DEFAULT_LEAD_CARD_CONFIG: Required<LeadCardConfig> = {
  showAvatar: true,
  showPhone: true,
  showProperty: true,
  showAdvisor: true,
  showLastContact: true,
  showPotentialValue: true,
  showFollowUp: true,
};

export interface LeadCardProps {
  lead: Lead;
  property?: Property;
  advisor?: Advisor;
  variant?: 'kanban' | 'list';
  config?: LeadCardConfig;
  stages?: Array<{ name: PipelineStage; stageKey: string }>;
  pending?: boolean;
  dragging?: boolean;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent<HTMLElement>, leadId: string) => void;
  onDragEnd?: () => void;
  onOpenDetail?: (lead: Lead) => void;
  onMoveStage?: (leadId: string, stageKey: string) => void;
  className?: string;
}

export const LeadCard: React.FC<LeadCardProps> = ({
  lead,
  property,
  advisor,
  variant = 'kanban',
  config,
  stages,
  pending = false,
  dragging = false,
  draggable = true,
  onDragStart,
  onDragEnd,
  onOpenDetail,
  onMoveStage,
  className = '',
}) => {
  const cfg = { ...DEFAULT_LEAD_CARD_CONFIG, ...config };
  const isList = variant === 'list';
  const currentStageKey = lead.stageKey ?? stages?.find((stage) => stage.name === lead.stage)?.stageKey ?? lead.stage;
  const gender = inferGenderFromName(lead.name);
  const GenderIcon = gender === 'female' ? Venus : gender === 'male' ? Mars : UserRound;

  return (
    <article
      data-testid={`lead-card-${lead.id}`}
      draggable={draggable && !pending}
      onDragStart={(e) => onDragStart?.(e, lead.id)}
      onDragEnd={() => onDragEnd?.()}
      aria-busy={pending}
      className={`rounded-xl border bg-card p-3.5 shadow-xs transition-[border-color,box-shadow,opacity,transform] duration-150 hover:border-border-strong hover:shadow-sm focus-within:border-primary ${
        dragging ? 'scale-[0.98] opacity-40' : 'opacity-100'
      } ${pending ? 'border-primary-soft bg-primary-tint' : 'border-border'} ${
        draggable ? 'cursor-grab active:cursor-grabbing' : ''
      } ${className}`}
    >
      <div className="space-y-1.5">
        <div className="flex items-center gap-2.5">
          {cfg.showAvatar && (
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-primary-soft bg-primary-tint text-primary-text"
              aria-hidden="true"
            >
              <GenderIcon className="h-[18px] w-[18px]" strokeWidth={1.8} />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onOpenDetail?.(lead)}
              className="block max-w-full truncate rounded text-left text-sm font-semibold text-foreground transition-colors hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {lead.name}
            </button>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-medium text-text-3">
                {lead.source}
              </span>
              {cfg.showFollowUp && (
                <StatusBadge status={lead.followUpStatus} showIcon={false} />
              )}
            </div>
          </div>
          {pending && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary-text" aria-label="Guardando cambios" />}
        </div>
      </div>

      <div className={`mt-3 ${isList ? 'grid grid-cols-2 gap-2' : 'space-y-2'}`}>
        {cfg.showPhone && (
          <div className="flex items-center gap-1.5 text-xs text-text-2 tabular-nums">
            <Phone className="h-3.5 w-3.5 shrink-0 text-text-3" aria-hidden="true" />
            <span className="truncate">{lead.phone}</span>
          </div>
        )}

        {cfg.showProperty && property && (
          <div className="flex items-center gap-1.5 text-xs text-text-2">
            <Building className="h-3.5 w-3.5 shrink-0 text-text-3" aria-hidden="true" />
            <span className="truncate font-medium">{property.title}</span>
          </div>
        )}

        {cfg.showAdvisor && advisor && (
          <div className="flex items-center gap-1.5 text-xs text-text-2">
            <UserCheck className="h-3.5 w-3.5 shrink-0 text-text-3" aria-hidden="true" />
            <span className="truncate">{advisor.name}</span>
          </div>
        )}

        {cfg.showLastContact && (
          <div className="flex items-center gap-1.5 text-[11px] text-text-3 tabular-nums">
            <CalendarClock className="h-3.5 w-3.5 shrink-0 text-text-3" aria-hidden="true" />
            <span>Último contacto: {lead.lastContactDate || 'Sin registro'}</span>
          </div>
        )}
      </div>

      {lead.lossReason && lead.stage === 'Perdido' && (
        <p className="mt-3 rounded-lg border border-danger-soft bg-danger-tint px-2.5 py-1.5 text-[11px] text-danger-text">
          Motivo: {lead.lossReason}
        </p>
      )}

      <div className="mt-3 space-y-2 border-t border-border pt-2.5">
        <div className="flex items-center justify-between gap-2">
          {cfg.showPotentialValue ? (
            <span className="whitespace-nowrap text-xs font-bold text-foreground tabular-nums">
              {formatMoney(lead.amountCents ?? Math.round(lead.potentialValueMXN * 100), lead.currency ?? "MXN")}
            </span>
          ) : (
            <span />
          )}

          {onOpenDetail && (
            <button
              type="button"
              onClick={() => onOpenDetail(lead)}
              aria-label={`Abrir detalle de ${lead.name}`}
              className="inline-flex h-7 shrink-0 items-center rounded-md border border-border-strong bg-card px-2.5 text-[11px] font-semibold text-text-2 transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Detalle
            </button>
          )}
        </div>

        {onMoveStage && stages && stages.length > 0 && (
          <label className="flex w-full items-center gap-1.5">
            <span className="sr-only">Mover etapa de {lead.name}</span>
            <ArrowRightLeft className="h-3 w-3 shrink-0 text-text-3" aria-hidden="true" />
            <select
              aria-label={`Etapa de ${lead.name}`}
              value={currentStageKey}
              disabled={pending}
              onChange={(e) => onMoveStage(lead.id, e.target.value)}
              className="ui-control h-8 min-w-0 flex-1 bg-subtle px-2 text-[11px] font-semibold disabled:cursor-not-allowed"
            >
              <option value={currentStageKey} disabled>{lead.stage}</option>
              {stages.map((stage) => (
                <option key={stage.stageKey} value={stage.stageKey}>
                  {stage.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </article>
  );
};
