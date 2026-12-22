import React, { useMemo, useState } from 'react';
import {
  Bot,
  Check,
  CheckCheck,
  Instagram,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  Send,
  UserCheck,
} from 'lucide-react';
import type {
  Advisor,
  ChannelType,
  Conversation,
  Property,
  RoleId,
} from '@/types/crm';
import { QUICK_REPLIES } from '@/lib/crm/mockData';
import { formatMXN, scopeConversationsByRole } from '@/lib/crm/crmLogic';
import { StatusBadge } from '@/components/inmobiliaria/ui/StatusBadge';
import { SearchInput, Tabs } from '@/components/inmobiliaria/ui/Primitives';
import { Button } from '@/components/ui/button';

export interface MessagingViewProps {
  conversations: Conversation[];
  properties: Property[];
  advisors: Advisor[];
  activeRole: RoleId;
  activeAdvisorId: string;
  onSendMessage: (convId: string, text: string) => void;
  onAddInternalNote: (convId: string, note: string) => void;
  onTransferConversation: (convId: string, newAdvisorId: string) => void;
  onToggleAI: (convId: string) => void;
  onSelectProperty: (prop: Property) => void;
}

function renderChannelBadge(channel: ChannelType) {
  switch (channel) {
    case 'WhatsApp':
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-success-text">
          <MessageCircle className="h-3 w-3" aria-hidden="true" />
          WhatsApp
        </span>
      );
    case 'Instagram':
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-danger-text">
          <Instagram className="h-3 w-3" aria-hidden="true" />
          Instagram
        </span>
      );
    case 'Messenger':
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-info-text">
          <MessageSquare className="h-3 w-3" aria-hidden="true" />
          Messenger
        </span>
      );
    case 'Correo':
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-text-3">
          <Mail className="h-3 w-3" aria-hidden="true" />
          Correo
        </span>
      );
  }
}

export const MessagingView: React.FC<MessagingViewProps> = ({
  conversations,
  properties,
  advisors,
  activeRole,
  activeAdvisorId,
  onSendMessage,
  onAddInternalNote,
  onTransferConversation,
  onToggleAI,
  onSelectProperty,
}) => {
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState<'Todos' | ChannelType>('Todos');
  const [selectedId, setSelectedId] = useState<string>(conversations[0]?.id ?? '');
  const [draft, setDraft] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [transferAdvisorId, setTransferAdvisorId] = useState('');

  const scoped = useMemo(() => {
    const byRole = scopeConversationsByRole(conversations, activeRole, activeAdvisorId);
    return byRole.filter((c) => {
      if (channelFilter !== 'Todos' && c.channel !== channelFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!c.contactName.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [conversations, activeRole, activeAdvisorId, channelFilter, search]);

  const activeConv =
    scoped.find((c) => c.id === selectedId) ?? scoped[0] ?? null;

  const relatedProp = activeConv
    ? properties.find((p) => p.id === activeConv.propertyId)
    : undefined;
  const assignedAdvisor = activeConv
    ? advisors.find((a) => a.id === activeConv.advisorId)
    : undefined;

  return (
    <div className="ui-panel grid min-h-[620px] grid-cols-1 overflow-hidden md:h-[720px] md:grid-cols-12 md:grid-rows-[minmax(0,1fr)_auto] lg:h-[min(760px,calc(100vh_-_12rem))] lg:grid-rows-1">
      {/* Column 1: Conversations List */}
      <div className="flex max-h-96 min-h-0 min-w-0 flex-col border-b border-border md:col-span-4 md:max-h-none md:border-b-0 md:border-r lg:col-span-3">
        <div className="space-y-2.5 border-b border-border p-3 sm:p-3.5">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Buscar contacto..."
            ariaLabel="Buscar conversación"
          />
          <Tabs
            activeTab={channelFilter}
            onChange={setChannelFilter}
            tabs={[
              { id: 'Todos', label: 'Todos' },
              { id: 'WhatsApp', label: 'WhatsApp' },
              { id: 'Instagram', label: 'Instagram' },
              { id: 'Messenger', label: 'Messenger' },
              { id: 'Correo', label: 'Correo' },
            ]}
            className="w-full"
          />
        </div>

        <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain">
          {scoped.length === 0 ? (
            <p className="p-6 text-center text-xs text-text-3">
              No hay conversaciones en este filtro.
            </p>
          ) : (
            scoped.map((conv) => {
              const isSelected = activeConv?.id === conv.id;
              const lastMsg = conv.messages[conv.messages.length - 1];
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setSelectedId(conv.id)}
                  aria-current={isSelected ? 'true' : undefined}
                  className={`flex w-full min-w-0 items-start gap-3 p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                    isSelected
                      ? 'bg-primary-tint ring-1 ring-inset ring-primary-soft'
                      : 'hover:bg-hover'
                  }`}
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-overlay-foreground"
                    style={{ backgroundColor: conv.avatarColor }}
                  >
                    {conv.avatarInitials}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-foreground">
                        {conv.contactName}
                      </span>
                      <span className="shrink-0 text-[10px] text-text-3 tabular-nums">
                        {conv.lastMessageTime}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      {renderChannelBadge(conv.channel)}
                      {conv.unreadCount > 0 && (
                        <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground tabular-nums">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-[11px] text-text-3">
                      {lastMsg?.text}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Column 2: Active Conversation */}
      <div className="flex min-h-0 min-w-0 flex-col border-b border-border md:col-span-8 md:border-b-0 md:border-r lg:col-span-6">
        {activeConv ? (
          <>
            {/* Conversation Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-3 sm:px-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-overlay-foreground"
                  style={{ backgroundColor: activeConv.avatarColor }}
                >
                  {activeConv.avatarInitials}
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-foreground">
                    {activeConv.contactName}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    {renderChannelBadge(activeConv.channel)}
                    <span className="text-[11px] text-text-3">·</span>
                    <button
                      type="button"
                      onClick={() => onToggleAI(activeConv.id)}
                      aria-pressed={activeConv.aiActive}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        activeConv.aiActive
                          ? 'border-primary-soft bg-primary-tint text-primary-text'
                          : 'border-border bg-panel text-text-2 hover:bg-hover hover:text-foreground'
                      }`}
                    >
                      <Bot className="h-3 w-3" aria-hidden="true" />
                      <span>
                        {activeConv.aiActive ? 'Agente IA activo' : 'Agente IA en pausa'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex w-full flex-col gap-1.5 sm:w-auto sm:flex-row sm:items-center">
                <select
                  aria-label="Seleccionar asesor para transferir"
                  value={transferAdvisorId || activeConv.advisorId}
                  onChange={(e) => setTransferAdvisorId(e.target.value)}
                  className="ui-control h-8 min-w-0 text-xs sm:w-44"
                >
                  {advisors.filter((advisor) => advisor.active || advisor.id === activeConv.advisorId).map((advisor) => (
                    <option key={advisor.id} value={advisor.id} disabled={!advisor.active}>
                      {advisor.name}{!advisor.active ? " (suspendido)" : ""}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onTransferConversation(
                      activeConv.id,
                      transferAdvisorId || activeConv.advisorId,
                    )
                  }
                  className="w-full sm:w-auto"
                >
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Transferir a asesor</span>
                </Button>
              </div>
            </div>

            {/* Message Bubbles */}
            <div className="thread-bg min-h-80 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 sm:p-4 md:min-h-0">
              {activeConv.messages.map((msg) => {
                const isOutbound = msg.sender === 'advisor' || msg.sender === 'ai';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isOutbound ? 'items-end' : 'items-start'}`}
                  >
                    {msg.sender === 'ai' && (
                      <span className="mb-1 inline-flex items-center gap-1 text-[10px] font-semibold text-primary-text">
                        <Bot className="h-3 w-3" aria-hidden="true" />
                        Respuesta automática IA
                      </span>
                    )}
                    <div
                      className={`max-w-[88%] rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed sm:max-w-[82%] ${
                        msg.sender === 'advisor'
                          ? 'border-bubble-out-border bg-bubble-out text-bubble-out-text'
                          : msg.sender === 'ai'
                            ? 'border-primary-soft bg-primary-tint text-foreground'
                            : 'border-bubble-in-border bg-bubble-in text-foreground'
                      }`}
                    >
                      {msg.text}
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-[10px] text-text-3 tabular-nums">
                      <span>{msg.timestamp}</span>
                      {isOutbound &&
                        (msg.status === 'leido' ? (
                          <CheckCheck className="h-3 w-3 text-info" aria-hidden="true" />
                        ) : (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Quick Replies + Composer */}
            <div className="border-t border-border p-3">
              <div className="mb-2.5 flex gap-1.5 overflow-x-auto pb-1">
                {QUICK_REPLIES.map((qr) => (
                  <button
                    key={qr}
                    type="button"
                    onClick={() => setDraft(qr)}
                    className="shrink-0 rounded-lg border border-border bg-subtle px-2.5 py-1 text-[11px] font-medium text-text-2 transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {qr}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!draft.trim()) return;
                  onSendMessage(activeConv.id, draft.trim());
                  setDraft('');
                }}
                className="flex min-w-0 items-center gap-2"
              >
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Escribe un mensaje (simulado en prototipo)..."
                  aria-label="Escribir mensaje"
                  className="ui-control h-9 min-w-0 flex-1 text-xs"
                />
                <Button type="submit" className="px-3.5 text-xs">
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Enviar</span>
                </Button>
              </form>
            </div>
          </>
        ) : (
          <div className="ui-empty m-4 flex-1 text-xs text-text-3">
            Selecciona una conversación para iniciar.
          </div>
        )}
      </div>

      {/* Column 3: Contact & Property Details + Internal Notes */}
      <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto overscroll-contain p-3 sm:p-4 md:col-span-12 md:grid md:max-h-72 md:grid-cols-3 md:border-t lg:col-span-3 lg:max-h-none lg:flex lg:flex-col lg:border-t-0">
        {activeConv && (
          <>
            <div className="min-w-0">
              <h3 className="text-xs font-bold text-foreground">
                Datos del contacto
              </h3>
              <div className="mt-2.5 space-y-2 text-xs text-text-2">
                <p className="flex items-center gap-2 tabular-nums">
                  <Phone className="h-3.5 w-3.5 text-text-3" />
                  <span>{activeConv.contactPhone}</span>
                </p>
                <p className="flex items-center gap-2 truncate">
                  <Mail className="h-3.5 w-3.5 shrink-0 text-text-3" />
                  <span className="truncate">{activeConv.contactEmail}</span>
                </p>
                <p className="text-[11px] text-text-3">
                  Asesor actual:{' '}
                  <strong className="text-foreground">
                    {assignedAdvisor?.name}
                  </strong>
                </p>
              </div>
            </div>

            {relatedProp && (
              <div className="min-w-0 border-t border-border pt-3">
                <h3 className="text-xs font-bold text-foreground">
                  Propiedad de interés
                </h3>
                <div className="mt-2.5 min-w-0 overflow-hidden rounded-xl border border-border">
                  <img
                    src={relatedProp.images[0]}
                    alt={relatedProp.title}
                    referrerPolicy="no-referrer"
                    className="h-24 w-full bg-subtle object-cover"
                  />
                  <div className="p-2.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-semibold text-primary-text">
                        {relatedProp.operation}
                      </span>
                      <StatusBadge status={relatedProp.status} showIcon={false} />
                    </div>
                    <p className="mt-1 truncate text-xs font-semibold text-foreground">
                      {relatedProp.title}
                    </p>
                    <p className="text-xs font-bold text-foreground tabular-nums">
                      {formatMXN(relatedProp.priceMXN)}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onSelectProperty(relatedProp)}
                      className="mt-2 w-full text-[11px]"
                    >
                      Abrir ficha
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Internal Notes */}
            <div className="min-w-0 border-t border-border pt-3">
              <h3 className="text-xs font-bold text-foreground">
                Notas internas
              </h3>
              <ul className="mt-2 space-y-1.5">
                {activeConv.internalNotes.map((note, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg border border-warning-soft bg-warning-tint p-2 text-[11px] text-warning-text"
                  >
                    {note}
                  </li>
                ))}
              </ul>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!internalNote.trim()) return;
                  onAddInternalNote(activeConv.id, internalNote.trim());
                  setInternalNote('');
                }}
                className="mt-2.5 flex flex-wrap gap-1.5"
              >
                <input
                  type="text"
                  value={internalNote}
                  onChange={(e) => setInternalNote(e.target.value)}
                  placeholder="Agregar nota privada..."
                  className="ui-control h-8 min-w-40 flex-1 text-[11px]"
                />
                <Button type="submit" size="sm" className="shrink-0">
                  Guardar
                </Button>
              </form>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
