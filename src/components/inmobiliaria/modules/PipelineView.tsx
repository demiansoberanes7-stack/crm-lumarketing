import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Inbox,
  Mail,
  MessageSquarePlus,
  Phone,
  Plus,
  Sliders,
} from 'lucide-react';
import type {
  Advisor,
  Currency,
  Lead,
  LeadCreateInput,
  Property,
  RoleId,
  RolePermissionsMatrix,
} from '@/types/crm';
import { formatMoney, parseMoneyToCents } from '@/lib/crm/property-mapping';
import { hasPermission, scopeLeadsByRole } from '@/lib/crm/crmLogic';
import type { PipelineStageDto } from '@/lib/crm/pipeline-api';
import {
  DEFAULT_LEAD_CARD_CONFIG,
  LeadCard,
  type LeadCardConfig,
} from '@/components/inmobiliaria/ui/LeadCard';
import { StatusBadge } from '@/components/inmobiliaria/ui/StatusBadge';
import { Button } from '@/components/ui/button';
import { Drawer, Modal, SearchInput } from '@/components/inmobiliaria/ui/Primitives';

export interface PipelineViewProps {
  leads: Lead[];
  stages: PipelineStageDto[];
  loading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onLoadDetail: (leadId: string) => Promise<Lead>;
  properties: Property[];
  advisors: Advisor[];
  activeRole: RoleId;
  activeAdvisor: Advisor;
  rolePermissions: RolePermissionsMatrix;
  onMoveStage: (leadId: string, toStageKey: string, lossReason?: string) => Promise<void>;
  onAddNote: (leadId: string, text: string) => Promise<void>;
  onAssignAdvisor: (leadId: string, advisorId: string) => Promise<void>;
  onCreateLead: (lead: LeadCreateInput) => Promise<void>;
}

const STAGE_ORDER = ['nuevo', 'contactado', 'visita_agendada', 'visita_realizada', 'oferta', 'cerrado_ganado', 'perdido'];

const STAGE_ACCENTS: Record<string, string> = {
  nuevo: 'var(--chart-6)',
  contactado: 'var(--chart-1)',
  visita_agendada: 'var(--chart-4)',
  visita_realizada: 'var(--chart-2)',
  oferta: 'var(--chart-3)',
  cerrado_ganado: 'var(--success)',
  perdido: 'var(--danger)',
};

function stageAccent(stage: PipelineStageDto): string {
  return STAGE_ACCENTS[stage.stageKey] ?? (stage.kind === 'won' ? 'var(--success)' : stage.kind === 'lost' ? 'var(--danger)' : 'var(--accent)');
}

function nextStageOptions(lead: Lead, stages: PipelineStageDto[], role: RoleId): PipelineStageDto[] {
  if (!lead.stageKey) return [];
  const currentIndex = STAGE_ORDER.indexOf(lead.stageKey);
  if (currentIndex < 0 || lead.stageKey === 'cerrado_ganado' || lead.stageKey === 'perdido') return [];
  if (role === 'administrador') return stages.filter((stage) => stage.stageKey !== lead.stageKey);
  return stages.filter((stage) => {
    if (stage.stageKey === 'perdido') return true;
    if (stage.stageKey === 'cerrado_ganado') return lead.stageKey === 'oferta';
    return STAGE_ORDER.indexOf(stage.stageKey) === currentIndex + 1;
  });
}

export const PipelineView: React.FC<PipelineViewProps> = ({
  leads,
  stages,
  loading,
  error,
  onRefresh,
  onLoadDetail,
  properties,
  advisors,
  activeRole,
  activeAdvisor,
  rolePermissions,
  onMoveStage,
  onAddNote,
  onAssignAdvisor,
  onCreateLead,
}) => {
  const [search, setSearch] = useState('');
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [detailLead, setDetailLead] = useState<Lead | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<string | null>(null);
  const [lossPrompt, setLossPrompt] = useState<{ leadId: string; reason: string } | null>(null);
  const [showCardConfig, setShowCardConfig] = useState(false);
  const [cardConfig, setCardConfig] = useState<Required<LeadCardConfig>>(DEFAULT_LEAD_CARD_CONFIG);
  const [newLeadOpen, setNewLeadOpen] = useState(false);
  const [busyLeadId, setBusyLeadId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const canCreate = hasPermission(rolePermissions, activeRole, 'prospectos', 'create');
  const canAssign = hasPermission(rolePermissions, activeRole, 'prospectos', 'assign');

  const scopedLeads = useMemo(() => {
    const byRole = scopeLeadsByRole(leads, activeRole, activeAdvisor.id);
    const q = search.trim().toLowerCase();
    if (!q) return byRole;
    return byRole.filter((lead) => {
      const property = properties.find((item) => item.id === lead.propertyId);
      return lead.name.toLowerCase().includes(q) || lead.phone.toLowerCase().includes(q) || (property?.title.toLowerCase().includes(q) ?? false);
    });
  }, [leads, activeRole, activeAdvisor.id, search, properties]);

  useEffect(() => {
    if (!selectedLeadId) {
      setDetailLead(null);
      setDetailError(null);
      return;
    }
    let active = true;
    setDetailLoading(true);
    setDetailError(null);
    void onLoadDetail(selectedLeadId)
      .then((lead) => { if (active) setDetailLead(lead); })
      .catch((cause: unknown) => { if (active) setDetailError(cause instanceof Error ? cause.message : 'No se pudo cargar el detalle'); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selectedLeadId, onLoadDetail]);

  const reloadDetail = async (leadId: string) => {
    setDetailLoading(true);
    try {
      setDetailLead(await onLoadDetail(leadId));
      setDetailError(null);
    } catch (cause) {
      setDetailError(cause instanceof Error ? cause.message : 'No se pudo recargar el detalle');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleStageRequest = async (leadId: string, stageKey: string, lossReason?: string): Promise<boolean> => {
    const lead = leads.find((item) => item.id === leadId);
    if (!lead || lead.stageKey === stageKey) return false;
    if (stageKey === 'perdido' && !lossReason) {
      setLossPrompt({ leadId, reason: '' });
      return false;
    }
    if (!nextStageOptions(lead, stages, activeRole).some((stage) => stage.stageKey === stageKey)) {
      setActionError('La transición no está permitida para tu rol o la etapa actual.');
      return false;
    }
    setBusyLeadId(leadId);
    setActionError(null);
    try {
      await onMoveStage(leadId, stageKey, lossReason);
      if (selectedLeadId === leadId) await reloadDetail(leadId);
      return true;
    } catch {
      // El contexto ya muestra el error real de la API; no se simula el movimiento.
      return false;
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleAssign = async (leadId: string, advisorId: string) => {
    setBusyLeadId(leadId);
    setActionError(null);
    try {
      await onAssignAdvisor(leadId, advisorId);
      await reloadDetail(leadId);
    } catch {
      // El error se muestra por el proveedor.
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleNote = async (leadId: string) => {
    if (!noteText.trim()) return;
    setBusyLeadId(leadId);
    try {
      await onAddNote(leadId, noteText.trim());
      setNoteText('');
      await reloadDetail(leadId);
    } catch {
      // Conserva el texto para reintentar cuando falle la API.
    } finally {
      setBusyLeadId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-xs sm:flex-row sm:items-center">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Buscar prospecto, teléfono o inmueble..." ariaLabel="Buscar prospectos" className="w-full sm:w-80" />
          <button type="button" onClick={() => setShowCardConfig((value) => !value)} aria-expanded={showCardConfig} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-card px-3 text-xs font-semibold text-text-2 transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
            Personalizar tarjetas
          </button>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-text-3 tabular-nums"><strong className="text-foreground">{scopedLeads.length}</strong> prospectos</span>
          {canCreate && <button type="button" onClick={() => setNewLeadOpen(true)} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-primary bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card whitespace-nowrap"><Plus className="h-4 w-4" aria-hidden="true" />Nuevo prospecto</button>}
        </div>
      </div>

      {showCardConfig && (
        <div className="rounded-xl border border-info-soft bg-info-tint p-4">
          <p className="mb-3 text-xs font-semibold text-info-text">Campos visibles en las tarjetas</p>
          <div className="flex flex-wrap gap-x-4 gap-y-2.5">
            {([['showAvatar', 'Avatar'], ['showPhone', 'Teléfono'], ['showProperty', 'Propiedad de interés'], ['showAdvisor', 'Asesor asignado'], ['showLastContact', 'Último contacto'], ['showPotentialValue', 'Valor potencial'], ['showFollowUp', 'Indicador seguimiento']] as [keyof LeadCardConfig, string][]).map(([key, label]) => (
              <label key={key} className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-card px-2.5 py-1.5 text-xs font-medium text-text-2"><input type="checkbox" checked={cardConfig[key]} onChange={() => setCardConfig((previous) => ({ ...previous, [key]: !previous[key] }))} className="h-3.5 w-3.5 rounded border-border-strong accent-primary" />{label}</label>
            ))}
          </div>
        </div>
      )}

      {actionError && <div role="alert" className="rounded-xl border border-danger-soft bg-danger-tint px-4 py-3 text-xs text-danger-text">{actionError}</div>}
      {error && <div role="alert" className="flex flex-col items-start justify-between gap-3 rounded-xl border border-danger-soft bg-danger-tint px-4 py-3 text-xs text-danger-text sm:flex-row sm:items-center"><span>{error}</span><button type="button" onClick={() => void onRefresh()} className="inline-flex h-8 shrink-0 items-center rounded-lg border border-danger-soft bg-card px-3 font-semibold text-danger-text transition-colors hover:bg-danger-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Reintentar</button></div>}

      {loading && leads.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Cargando pipeline">
          {Array.from({ length: Math.max(stages.length, 4) }).map((_, index) => (
            <div key={index} className="overflow-hidden rounded-xl border border-border bg-subtle">
              <div className="border-t-[3px] border-border bg-card p-4"><div className="ui-skeleton h-4 w-2/5" /><div className="ui-skeleton mt-2 h-3 w-1/3" /></div>
              <div className="space-y-3 p-3"><div className="ui-skeleton h-28 w-full" /><div className="ui-skeleton h-28 w-full" /></div>
            </div>
          ))}
        </div>
      ) : stages.length === 0 ? (
        <div className="ui-empty"><Inbox className="mb-3 h-7 w-7 text-text-3" aria-hidden="true" /><p className="text-sm font-medium text-foreground">No hay etapas configuradas</p><p className="mt-1 text-xs text-text-3">Solicita la configuración del pipeline a un administrador.</p></div>
      ) : (
        <div className="flex snap-x snap-mandatory items-stretch gap-4 overflow-x-auto pb-4 sm:snap-none">
          {stages.map((stage) => {
            const columnLeads = scopedLeads.filter((lead) => lead.stageId === stage.id || lead.stageKey === stage.stageKey).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
            const totals = new Map<Currency, number>();
            for (const lead of columnLeads) totals.set(lead.currency ?? 'MXN', (totals.get(lead.currency ?? 'MXN') ?? 0) + (lead.amountCents ?? 0));
            const isOver = dragOverStage === stage.stageKey;
            const accent = stageAccent(stage);
            return (
              <section
                key={stage.id}
                data-testid={`pipeline-column-${stage.name}`}
                aria-label={`Etapa ${stage.name}`}
                onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDragOverStage(stage.stageKey); }}
                onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOverStage(null); }}
                onDrop={(event) => { event.preventDefault(); setDragOverStage(null); const id = draggedLeadId || event.dataTransfer.getData('text/plain'); if (id) void handleStageRequest(id, stage.stageKey); setDraggedLeadId(null); }}
                className={`flex h-[calc(100vh-300px)] min-h-[480px] max-h-[760px] w-[300px] shrink-0 snap-start flex-col overflow-hidden rounded-xl border bg-subtle shadow-xs transition-[border-color,box-shadow,background-color] ${isOver ? 'border-primary bg-primary-tint ring-[3px] ring-primary-soft' : 'border-border'}`}
              >
                <header className="shrink-0 border-t-[3px] px-3 py-3" style={{ borderTopColor: accent, backgroundColor: `color-mix(in srgb, ${accent} 9%, var(--bg))` }}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-2 truncate text-xs font-bold text-foreground"><span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />{stage.name}</h3>
                      <p className="mt-1 text-[11px] font-medium text-text-3 tabular-nums">{[...totals.entries()].map(([currency, cents]) => formatMoney(cents, currency)).join(' · ') || formatMoney(0, 'MXN')}</p>
                    </div>
                    <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full border border-border bg-card px-2 text-xs font-bold text-foreground shadow-xs tabular-nums">{columnLeads.length}</span>
                  </div>
                </header>
                <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
                  {columnLeads.length === 0 ? (
                    <div className={`flex h-28 flex-col items-center justify-center rounded-lg border border-dashed px-4 text-center ${isOver ? 'border-primary bg-card text-primary-text' : 'border-border-strong bg-card text-text-3'}`}>
                      <Inbox className="mb-2 h-5 w-5" aria-hidden="true" />
                      <p className="text-xs font-medium">{isOver ? 'Suelta para mover el prospecto' : 'Sin prospectos'}</p>
                      {!isOver && <p className="mt-1 text-[11px] text-text-3">Arrastra una tarjeta a esta etapa</p>}
                    </div>
                  ) : columnLeads.map((lead) => (
                    <LeadCard
                      key={lead.id}
                      lead={lead}
                      property={properties.find((property) => property.id === lead.propertyId)}
                      advisor={advisors.find((advisor) => advisor.id === lead.advisorId)}
                      config={cardConfig}
                      stages={nextStageOptions(lead, stages, activeRole).map((item) => ({ name: item.name, stageKey: item.stageKey }))}
                      pending={busyLeadId === lead.id}
                      dragging={draggedLeadId === lead.id}
                      onDragStart={(event, id) => { setDraggedLeadId(id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', id); }}
                      onDragEnd={() => { setDraggedLeadId(null); setDragOverStage(null); }}
                      onOpenDetail={(item) => setSelectedLeadId(item.id)}
                      onMoveStage={(id, key) => void handleStageRequest(id, key)}
                    />
                  ))}
                </div>
                <footer className="shrink-0 border-t border-border bg-card px-3 py-2 text-[10px] font-medium uppercase tracking-[0.1em] text-text-3">
                  {columnLeads.length} {columnLeads.length === 1 ? 'prospecto' : 'prospectos'}
                </footer>
              </section>
            );
          })}
        </div>
      )}

      <Drawer open={Boolean(selectedLeadId)} onClose={() => setSelectedLeadId(null)} title={detailLead?.name ?? 'Prospecto'} subtitle={detailLead ? `${detailLead.stage} · ${detailLead.source}` : undefined}>
        {detailLoading && !detailLead && <div className="p-5 text-sm text-text-3">Cargando detalle…</div>}
        {detailError && <div role="alert" className="m-4 rounded-lg border border-danger-soft bg-danger-tint p-3 text-xs text-danger-text">{detailError}</div>}
        {detailLead && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-subtle p-3.5">
              <div><span className="text-[11px] text-text-3">Valor potencial</span><p className="text-lg font-bold text-foreground tabular-nums">{formatMoney(detailLead.amountCents ?? Math.round(detailLead.potentialValueMXN * 100), detailLead.currency ?? 'MXN')}</p></div>
              <StatusBadge status={detailLead.followUpStatus} size="md" />
            </div>
            <div className="space-y-2 text-xs">
              <p className="flex items-center gap-2 text-foreground tabular-nums"><Phone className="h-3.5 w-3.5 text-text-4" />{detailLead.phone}</p>
              {detailLead.email && <p className="flex items-center gap-2 text-foreground"><Mail className="h-3.5 w-3.5 text-text-4" />{detailLead.email}</p>}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block"><span className="mb-1 block text-[11px] font-medium text-text-3">Etapa actual</span><select value={detailLead.stageKey ?? detailLead.stage} disabled={busyLeadId === detailLead.id || nextStageOptions(detailLead, stages, activeRole).length === 0} onChange={(event) => void handleStageRequest(detailLead.id, event.target.value)} className="ui-control h-9"><option value={detailLead.stageKey ?? detailLead.stage}>{detailLead.stage}</option>{nextStageOptions(detailLead, stages, activeRole).map((stage) => <option key={stage.stageKey} value={stage.stageKey}>{stage.name}</option>)}</select></label>
              <label className="block"><span className="mb-1 block text-[11px] font-medium text-text-3">Asesor asignado</span><select disabled={!canAssign || busyLeadId === detailLead.id} value={detailLead.advisorId} onChange={(event) => void handleAssign(detailLead.id, event.target.value)} className="ui-control h-9"><option value="" disabled>Sin asignar</option>{advisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.name}</option>)}</select></label>
            </div>
            <form onSubmit={(event) => { event.preventDefault(); void handleNote(detailLead.id); }} className="space-y-2 border-t border-border pt-4">
              <label className="block"><span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-foreground"><MessageSquarePlus className="h-3.5 w-3.5 text-primary" />Registrar nota de seguimiento</span><textarea rows={2} value={noteText} onChange={(event) => setNoteText(event.target.value)} placeholder="Llamada realizada, enviamos corrida financiera…" className="ui-control h-20 py-2" /></label>
              <Button type="submit" size="sm" disabled={!noteText.trim() || busyLeadId === detailLead.id}>Guardar nota</Button>
            </form>
            <div className="space-y-2"><h4 className="text-xs font-semibold text-foreground">Notas</h4>{detailLead.notes.length === 0 ? <p className="text-xs text-text-3">Todavía no hay notas registradas.</p> : detailLead.notes.map((note) => <div key={note.id} className="rounded-lg border border-border bg-subtle p-2.5 text-xs"><div className="flex justify-between text-[11px] text-text-3"><span className="font-semibold text-foreground">{note.author}</span><span className="tabular-nums">{new Date(note.date).toLocaleDateString('es-MX')}</span></div><p className="mt-1 text-foreground">{note.text}</p></div>)}</div>
            <div className="space-y-2 border-t border-border pt-4"><h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground"><Clock className="h-3.5 w-3.5 text-text-4" />Historial comercial</h4><ul className="space-y-2">{detailLead.history.map((event) => <li key={event.id} className="text-xs text-text-2"><span className="font-mono text-[11px] text-text-4">{new Date(event.date).toLocaleDateString('es-MX')}</span> — {event.event}</li>)}</ul></div>
          </div>
        )}
      </Drawer>

      {lossPrompt && <LossModal reason={lossPrompt.reason} onReason={(reason) => setLossPrompt({ ...lossPrompt, reason })} onClose={() => setLossPrompt(null)} onConfirm={async (reason) => { const saved = await handleStageRequest(lossPrompt.leadId, 'perdido', reason); if (saved) setLossPrompt(null); return saved; }} />}
      {newLeadOpen && <NewLeadModal properties={properties} advisors={advisors} stages={stages} defaultAdvisorId={activeAdvisor.id} canAssign={canAssign} onClose={() => setNewLeadOpen(false)} onSubmit={onCreateLead} />}
    </div>
  );
};

const LossModal: React.FC<{ reason: string; onReason: (reason: string) => void; onClose: () => void; onConfirm: (reason: string) => Promise<boolean> }> = ({ reason, onReason, onClose, onConfirm }) => {
  const [saving, setSaving] = useState(false);
  return <Modal open onClose={() => { if (!saving) onClose(); }} title="Registrar motivo de pérdida" subtitle="El motivo quedará en el historial comercial de PostgreSQL." size="md"><form onSubmit={async (event) => { event.preventDefault(); if (!reason) return; setSaving(true); try { const saved = await onConfirm(reason); if (!saved) setSaving(false); } catch { setSaving(false); } }} className="space-y-4"><label className="block"><span className="mb-1.5 block text-xs font-medium">Motivo principal</span><select value={reason} onChange={(event) => onReason(event.target.value)} className="ui-control"><option value="">Selecciona un motivo…</option><option value="Presupuesto fuera de rango">Presupuesto fuera de rango</option><option value="Crédito hipotecario no aprobado">Crédito hipotecario no aprobado</option><option value="Compró con otra inmobiliaria">Compró con otra inmobiliaria</option><option value="Cambio de planes o ubicación">Cambio de planes o ubicación</option><option value="Sin respuesta tras 5 intentos">Sin respuesta tras 5 intentos</option><option value="Precio fuera de rango">Precio fuera de rango</option><option value="Otro">Otro</option></select></label><div className="flex justify-end gap-2"><Button type="button" size="sm" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button><Button type="submit" size="sm" variant="destructive" disabled={!reason || saving}>{saving ? 'Guardando…' : 'Confirmar pérdida'}</Button></div></form></Modal>;
};

const NewLeadModal: React.FC<{ properties: Property[]; advisors: Advisor[]; stages: PipelineStageDto[]; defaultAdvisorId: string; canAssign: boolean; onClose: () => void; onSubmit: (data: LeadCreateInput) => Promise<void> }> = ({ properties, advisors, stages, defaultAdvisorId, canAssign, onClose, onSubmit }) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [advisorId, setAdvisorId] = useState(defaultAdvisorId);
  const [stageId, setStageId] = useState(stages.find((stage) => stage.kind === 'open')?.id ?? '');
  const [source, setSource] = useState<Lead['source']>('WhatsApp');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>('MXN');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedProperty = properties.find((property) => property.id === propertyId);
  const primaryListing = selectedProperty?.listings[0];
  return <Modal open onClose={() => { if (!saving) onClose(); }} title="Registrar nuevo prospecto" size="md"><form onSubmit={async (event) => { event.preventDefault(); if (!name.trim() || !phone.trim() || !stageId) return; const amountCents = parseMoneyToCents(amount); if (amount.trim() && amountCents === null) { setError('Captura un monto válido con hasta dos decimales.'); return; } setSaving(true); setError(null); try { await onSubmit({ name: name.trim(), phone: phone.trim(), email: email.trim() || null, propertyId: propertyId || null, advisorUserId: advisorId, stageId, amountCents, currency, source }); onClose(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo registrar el prospecto'); setSaving(false); } }} className="space-y-3.5">
    {error && <p role="alert" className="rounded-lg border border-danger-soft bg-danger-tint p-2.5 text-xs text-danger-text">{error}</p>}
    <label className="block"><span className="mb-1 block text-xs font-medium">Nombre completo *</span><input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej. Ricardo Morales" className="ui-control" /></label>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block"><span className="mb-1 block text-xs font-medium">Teléfono con código de país *</span><input required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+52 664 000 0000" className="ui-control" /></label><label className="block"><span className="mb-1 block text-xs font-medium">Canal de origen</span><select value={source} onChange={(event) => setSource(event.target.value as Lead['source'])} className="ui-control"><option>WhatsApp</option><option>Inmuebles24</option><option>Instagram</option><option>Referido</option><option>Sitio web</option></select></label></div>
    <label className="block"><span className="mb-1 block text-xs font-medium">Correo electrónico</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="cliente@empresa.mx" className="ui-control" /></label>
    <label className="block"><span className="mb-1 block text-xs font-medium">Propiedad de interés</span><select value={propertyId} onChange={(event) => { setPropertyId(event.target.value); const property = properties.find((item) => item.id === event.target.value); const listing = property?.listings[0]; if (listing) { setAmount((listing.priceCents / 100).toFixed(2)); setCurrency(listing.currency); } else { setAmount(''); setCurrency('MXN'); } }} className="ui-control"><option value="">Sin propiedad asociada</option>{properties.map((property) => <option key={property.id} value={property.id}>{property.title}</option>)}</select></label>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block"><span className="mb-1 block text-xs font-medium">Monto potencial</span><input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={primaryListing ? formatMoney(primaryListing.priceCents, primaryListing.currency) : '0.00'} className="ui-control" /></label><label className="block"><span className="mb-1 block text-xs font-medium">Moneda</span><select value={currency} onChange={(event) => setCurrency(event.target.value as Currency)} className="ui-control"><option>MXN</option><option>USD</option></select></label></div>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block"><span className="mb-1 block text-xs font-medium">Etapa inicial</span><select required value={stageId} onChange={(event) => setStageId(event.target.value)} className="ui-control">{stages.filter((stage) => stage.kind === 'open' || stage.kind === 'qualified').map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select></label><label className="block"><span className="mb-1 block text-xs font-medium">Asesor responsable</span><select required disabled={!canAssign} value={advisorId} onChange={(event) => setAdvisorId(event.target.value)} className="ui-control disabled:cursor-not-allowed">{advisors.filter((advisor) => advisor.active).map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.name}</option>)}</select></label></div>
    <div className="flex justify-end gap-2 pt-2"><Button type="button" size="sm" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button><Button type="submit" size="sm" disabled={saving || !stageId || !advisorId}>{saving ? 'Guardando…' : 'Crear prospecto'}</Button></div>
  </form></Modal>;
};
