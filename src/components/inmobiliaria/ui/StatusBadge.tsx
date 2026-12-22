import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileEdit,
  PauseCircle,
  RefreshCw,
  XCircle,
} from 'lucide-react';

export type BadgeTone = 'emerald' | 'blue' | 'amber' | 'rose' | 'slate' | 'indigo';

const STATUS_TONE_MAP: Record<string, BadgeTone> = {
  // Propiedades
  Disponible: 'emerald',
  Apartada: 'amber',
  'En negociación': 'blue',
  Vendida: 'indigo',
  Rentada: 'emerald',
  Borrador: 'slate',
  Retirada: 'rose',

  // Visitas (10 estados)
  Pendiente: 'amber',
  Aprobada: 'emerald',
  Tentativa: 'slate',
  'En curso': 'blue',
  Retrasada: 'amber',
  Completada: 'emerald',
  Cancelada: 'rose',
  Reprogramada: 'indigo',
  'No se presentó': 'rose',
  Rechazada: 'rose',

  // Contratos y Cobranza
  Vigente: 'emerald',
  'Por vencer': 'amber',
  Vencido: 'rose',
  Renovado: 'blue',
  Terminado: 'slate',
  Pagado: 'emerald',
  Parcial: 'amber',
  Atrasado: 'rose',
  Crédito: 'indigo',
  Aplicado: 'blue',
  Reembolsado: 'slate',
  Cancelado: 'rose',

  // Documentos y Seguimiento
  Aprobado: 'emerald',
  'En revisión': 'blue',
  Rechazado: 'rose',
  'Al día': 'emerald',
  'Seguimiento hoy': 'amber',
};

const TONE_CLASSES: Record<BadgeTone, string> = {
  emerald: 'border-success-soft bg-success-tint text-success-text',
  blue: 'border-info-soft bg-info-tint text-info-text',
  amber: 'border-warning-soft bg-warning-tint text-warning-text',
  rose: 'border-danger-soft bg-danger-tint text-danger-text',
  indigo: 'border-primary-soft bg-primary-tint text-primary-text',
  slate: 'border-border bg-panel text-text-2',
};

function renderStatusIcon(tone: BadgeTone, label: string) {
  const cls = 'w-3 h-3 shrink-0';
  if (label === 'Reprogramada') return <RefreshCw className={cls} aria-hidden="true" />;
  if (label === 'Borrador') return <FileEdit className={cls} aria-hidden="true" />;
  if (label === 'Tentativa') return <PauseCircle className={cls} aria-hidden="true" />;
  switch (tone) {
    case 'emerald':
    case 'indigo':
      return <CheckCircle2 className={cls} aria-hidden="true" />;
    case 'amber':
      return <Clock className={cls} aria-hidden="true" />;
    case 'rose':
      return <XCircle className={cls} aria-hidden="true" />;
    case 'blue':
      return <AlertCircle className={cls} aria-hidden="true" />;
    default:
      return null;
  }
}

export interface StatusBadgeProps {
  status: string;
  tone?: BadgeTone;
  size?: 'sm' | 'md';
  showIcon?: boolean;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  tone,
  size = 'sm',
  showIcon = true,
  className = '',
}) => {
  const resolvedTone = tone ?? STATUS_TONE_MAP[status] ?? 'slate';
  const paddingClass = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold tracking-wide whitespace-nowrap shrink-0 ${paddingClass} ${TONE_CLASSES[resolvedTone]} ${className}`}
    >
      {showIcon && renderStatusIcon(resolvedTone, status)}
      <span>{status}</span>
    </span>
  );
};
