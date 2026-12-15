"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Sparkles, UserRound } from "lucide-react";
import type {
  ConversationDto,
  FichaDto,
  FichaValue,
  StageDto,
} from "@/lib/types";
import { CHANNEL_LABEL, isAgentCapableChannel, isChannel, type Channel } from "@/lib/channels";
import { cn, formatPhone } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FichaPanel } from "@/components/ficha-panel";
import { MemberPicker, type CrmMember } from "@/components/member-picker";

const HANDOFF_LABELS: Record<string, string> = {
  cliente: "El cliente pidió un humano",
  modelo: "El agente decidió escalar",
  error: "Error del proveedor de IA",
  ventana: "Ventana de 24h cerrada",
  manual_reply: "Respondiste desde el teléfono — IA en pausa",
};

/**
 * `null` = no se pudo leer el perfil (p. ej. el operador no es propietario):
 * el estado del canal se toma del DTO, en modo sólo lectura.
 */
function readDisabledChannels(value: unknown): Channel[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter(
    (channel): channel is Channel =>
      typeof channel === "string" && isChannel(channel)
  );
}

export function ContactPanel({
  conversation,
  refreshKey = 0,
  onPatchConversation,
  onAssignmentChanged,
  onClose,
}: {
  conversation: ConversationDto;
  /** Aumenta con cada evento SSE relevante: dispara un refetch en vivo. */
  refreshKey?: number;
  onPatchConversation: (patch: {
    aiEnabled?: boolean;
    reactivate?: boolean;
  }) => Promise<void>;
  /** Avisa a la bandeja para que el filtro por asesor vea el cambio. */
  onAssignmentChanged?: () => void;
  onClose: () => void;
}) {
  type NoteHistoryItem = {
    id: string;
    body: string;
    source: string;
    createdAt: string;
  };
  const [notes, setNotes] = useState("");
  const [ficha, setFicha] = useState<FichaDto>({});
  const [noteHistory, setNoteHistory] = useState<NoteHistoryItem[]>([]);
  const [notesLoaded, setNotesLoaded] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [stages, setStages] = useState<StageDto[]>([]);
  const [currentStageId, setCurrentStageId] = useState<string | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  // Estado global del agente: sin esto, el toggle "Respondiendo" mentiría
  // cuando el agente aún no se ha configurado/encendido.
  const [agentEnabled, setAgentEnabled] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(false);
  // Política de canal (Ajustes → Agente). Sólo el propietario puede leerla y
  // cambiarla; para el resto se usa el estado que ya viene en el DTO.
  const [disabledChannels, setDisabledChannels] = useState<Channel[] | null>(null);
  const [savingChannel, setSavingChannel] = useState(false);
  const [channelSaveError, setChannelSaveError] = useState<string | null>(null);
  const [members, setMembers] = useState<CrmMember[]>([]);
  const [assignedUserId, setAssignedUserId] = useState<string | null>(
    conversation.contact.assignedUserId ?? null
  );
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);

  const contactId = conversation.contact.id;

  const agentReady = aiConfigured && agentEnabled;
  // El control es la FUENTE DE VERDAD de la conversación: el agente in-process
  // y cualquier cerebro externo conectado por /api/bot/* respetan este flag,
  // así que el toggle opera siempre — `agentReady` solo matiza el texto.
  const aiActive = conversation.aiEnabled && !conversation.handoffAt;
  /** Canales donde el turno del agente se dispara de verdad. */
  const agentCapable = isAgentCapableChannel(conversation.channel);
  // El canal manda sobre el chat: apagado el canal, ningún chat responde.
  const channelAiActive = disabledChannels
    ? !disabledChannels.includes(conversation.channel)
    : conversation.channelAiEnabled;

  // Carga inicial (incluye notas e historial): se re-ejecuta al cambiar de contacto.
  const refetch = useCallback(async () => {
    const [detail, stagesRes, agentRes, historyRes, membersRes] = await Promise.all([
      fetch(`/api/contacts/${contactId}`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/pipeline/stages").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/agent/profile").then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/contacts/${contactId}/notes`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/members").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null, null, null, null]);
    if (detail) {
      setNotes(detail.contact?.notes ?? "");
      setFicha(detail.contact?.ficha ?? {});
      setAssignedUserId(detail.contact?.assignedUserId ?? null);
      setMembers(membersRes?.members ?? []);
      setCurrentStageId(detail.stage?.id ?? null);
      setLeadId(detail.lead?.id ?? null);
    }
    if (stagesRes) setStages(stagesRes.stages);
    setNoteHistory(historyRes?.notes ?? []);
    setAgentEnabled(Boolean(agentRes?.profile?.enabled));
    setAiConfigured(Boolean(agentRes?.aiConfigured));
    setDisabledChannels(
      readDisabledChannels(agentRes?.profile?.disabledChannels)
    );
    setNotesLoaded(true);
  }, [contactId]);

  // Refetch en vivo (etapa/lead + estado del agente) SIN tocar las notas, para
  // no pisar lo que el operador esté escribiendo. Lo dispara el SSE.
  const refreshLive = useCallback(async () => {
    const [detail, agentRes] = await Promise.all([
      fetch(`/api/contacts/${contactId}`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/agent/profile").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (detail) {
      // La ficha SÍ se refresca en vivo: el agente la va llenando mientras la
      // conversación ocurre, y verla aparecer sola es justo para lo que sirve.
      // No pisa una edición a medias — el borrador vive dentro del panel.
      setFicha(detail.contact?.ficha ?? {});
      setCurrentStageId(detail.stage?.id ?? null);
      setLeadId(detail.lead?.id ?? null);
    }
    if (agentRes) {
      setAgentEnabled(Boolean(agentRes.profile?.enabled));
      setAiConfigured(Boolean(agentRes.aiConfigured));
      setDisabledChannels(
        readDisabledChannels(agentRes.profile?.disabledChannels)
      );
    }
  }, [contactId]);

  useEffect(() => {
    setNotesLoaded(false);
    void refetch();
  }, [refetch]);

  useEffect(() => {
    if (!notesLoaded) return; // la carga inicial ya trae el estado fresco
    void refreshLive();
  }, [refreshKey, notesLoaded, refreshLive]);

  async function asignarResponsable(next: string | null) {
    const previous = assignedUserId;
    setAssignedUserId(next);
    setSavingAssignment(true);
    setAssignmentError(null);
    const res = await fetch(`/api/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assignedUserId: next }),
    }).catch(() => null);
    setSavingAssignment(false);
    if (!res?.ok) {
      setAssignedUserId(previous);
      setAssignmentError("No se pudo asignar el responsable.");
      return;
    }
    onAssignmentChanged?.();
  }

  async function moveToStage(stageId: string) {
    if (!leadId || stageId === currentStageId) return;
    setCurrentStageId(stageId); // optimista
    await fetch(`/api/pipeline/leads/${leadId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stageId, position: 0 }),
    }).catch(() => null);
    void refreshLive();
  }

  /** Manda SOLO lo que cambió: el servidor hace merge (ver `server/bot/ficha`). */
  async function saveFicha(patch: Record<string, FichaValue | null>) {
    setFicha((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) delete next[k];
        else next[k] = v;
      }
      return next; // optimista: el refetch de abajo confirma
    });
    await fetch(`/api/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ficha: patch }),
    }).catch(() => null);
    void refreshLive();
  }

  async function saveNotes() {
    setSavingNotes(true);
    await fetch(`/api/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ notes }),
    }).catch(() => null);
    // El historial crece al guardar: refrescarlo sin tocar el textarea.
    const history = await fetch(`/api/contacts/${contactId}/notes`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (history) setNoteHistory(history.notes ?? []);
    setSavingNotes(false);
  }

  /** Apaga/enciende la IA para TODOS los chats del canal de esta conversación. */
  async function toggleChannelAi() {
    if (!disabledChannels || savingChannel) return;
    const previous = disabledChannels;
    const next = channelAiActive
      ? [...previous, conversation.channel]
      : previous.filter((channel) => channel !== conversation.channel);
    setDisabledChannels(next); // optimista
    setSavingChannel(true);
    setChannelSaveError(null);
    const res = await fetch("/api/agent/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ disabledChannels: next }),
    }).catch(() => null);
    setSavingChannel(false);
    if (!res?.ok) {
      setDisabledChannels(previous);
      setChannelSaveError("No se pudo guardar. Revisa tu conexión o permisos.");
    }
  }

  const currentIndex = stages.findIndex((s) => s.id === currentStageId);

  return (
    <div className="flex h-full flex-col">
      <header className="sticky top-0 flex items-center justify-between border-b bg-background px-4 py-3">
        <h3 className="kicker text-text-2">Detalles</h3>
        <button
          onClick={onClose}
          aria-label="Ocultar panel"
          className="flex min-h-11 min-w-11 items-center justify-center rounded text-text-3 hover:bg-accent hover:text-foreground"
        >
          <ChevronRight className="h-4 w-4" strokeWidth={1.7} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
        {/* Contacto */}
        <section className="border-b p-4">
          <div className="flex items-center gap-3">
            <ContactAvatar
              name={conversation.contact.name}
              seed={conversation.contact.id}
              size="md"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight">
                {conversation.contact.name}
              </p>
              <p className="text-xs text-text-3">
                {formatPhone(conversation.contact.phone)}
              </p>
            </div>
          </div>

          <div className="mt-3">
            <MemberPicker
              members={members}
              disabled={savingAssignment}
              label="Asesor responsable de la conversación"
              emptyLabel="Sin asignar"
              value={assignedUserId}
              onChange={(value) => void asignarResponsable(value)}
            />
            {assignmentError && <p role="alert" className="mt-1 text-xs text-destructive">{assignmentError}</p>}
          </div>

          {conversation.handoffAt && (
            <div className="mt-3 rounded-md border border-warning-soft bg-warning-tint p-3">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-warning-text">
                <UserRound className="h-4 w-4" strokeWidth={1.7} /> Atención humana
              </p>
              <p className="mt-1 text-xs text-warning-text opacity-80">
                {HANDOFF_LABELS[conversation.handoffReason ?? ""] ??
                  "La IA está en pausa en esta conversación."}
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-2 w-full"
                onClick={() => void onPatchConversation({ reactivate: true })}
              >
                Reactivar IA
              </Button>
            </div>
          )}

          {/* Los dos interruptores solo se muestran donde el agente incluido
              tiene camino: la ingesta de WhatsApp, Instagram, Messenger y
              TikTok llama al turno; comentarios, reseñas de Google y Mercado
              Libre nunca lo invocan. Ponerles un switch era prometer algo
              vacío. Un bot externo por /api/bot sí puede atenderlos. */}
          {agentCapable ? (
            <>
          <div className="mt-3 rounded-md border bg-subtle px-3 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">IA en esta conversación</p>
                <p className="text-[11px] text-text-3">
                  {conversation.handoffAt
                    ? "En pausa · atención humana"
                    : !conversation.aiEnabled
                      ? "En pausa"
                      : !channelAiActive
                        ? "En pausa · canal apagado"
                        : agentReady
                          ? "Respondiendo"
                          : "Activada"}
                </p>
              </div>
              <button
                role="switch"
                aria-checked={aiActive}
                aria-label="IA en esta conversación"
                onClick={() => {
                  void onPatchConversation({
                    aiEnabled: !conversation.aiEnabled,
                  });
                }}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 after:content-['']",
                  aiActive ? "bg-brand" : "bg-border-strong"
                )}
              >
                <span
                  className={cn(
                    "h-4 w-4 rounded-full bg-knob shadow-sm transition-transform",
                    aiActive ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>

            {!agentReady && (
              <div className="mt-2.5 flex items-start gap-2 rounded-md border border-warning-soft bg-warning-tint p-2.5">
                <Sparkles
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-text"
                  strokeWidth={1.7}
                />
                <p className="text-[11px] leading-relaxed text-warning-text">
                  {aiConfigured
                    ? "El agente de Zorro Tech no responde por su cuenta. Configura lo básico y enciéndelo (o conecta tu propio bot por la API)."
                    : "Falta la clave de IA de la instancia para que el agente responda, o conecta tu propio bot por la API."}
                  <Link
                    href={aiConfigured ? "/agent" : "/settings/agent"}
                    className="ml-1 whitespace-nowrap font-medium text-brand-text underline underline-offset-2 hover:text-brand"
                  >
                    {aiConfigured ? "Configurar agente →" : "Guardar clave de IA →"}
                  </Link>
                </p>
              </div>
            )}
          </div>

          {/* Canal: apaga la IA en todos sus chats, no sólo en este. */}
          <div className="mt-2 rounded-md border bg-subtle px-3 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">
                  IA en el canal · {CHANNEL_LABEL[conversation.channel]}
                </p>
                <p className="text-[11px] text-text-3">
                  {channelAiActive
                    ? "Encendida en todos sus chats"
                    : "Apagada en todos sus chats"}
                </p>
              </div>
              {disabledChannels ? (
                <button
                  role="switch"
                  aria-checked={channelAiActive}
                  aria-label={`IA en el canal ${CHANNEL_LABEL[conversation.channel]}`}
                  disabled={savingChannel}
                  onClick={() => void toggleChannelAi()}
                  className={cn(
                    "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 after:content-[''] disabled:opacity-60",
                    channelAiActive ? "bg-brand" : "bg-border-strong"
                  )}
                >
                  <span
                    className={cn(
                      "h-4 w-4 rounded-full bg-knob shadow-sm transition-transform",
                      channelAiActive ? "translate-x-4" : "translate-x-0"
                    )}
                  />
                </button>
              ) : (
                <span className="shrink-0 text-[11px] text-text-3">
                  Ajuste del propietario
                </span>
              )}
            </div>
            {!channelAiActive && (
              <p className="mt-2 text-[11px] leading-relaxed text-warning-text">
                La IA no responde en ningún chat de{" "}
                {CHANNEL_LABEL[conversation.channel]}, aunque el chat esté
                encendido. Se cambia en Ajustes → Agente.
              </p>
            )}
            {channelSaveError && (
              <p role="alert" className="mt-2 text-[11px] text-danger-text">
                {channelSaveError}
              </p>
            )}
          </div>
            </>
          ) : (
            <div className="mt-3 rounded-md border bg-subtle px-3 py-2.5">
              <p className="text-[13px] font-medium">
                IA en {CHANNEL_LABEL[conversation.channel]}
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-text-3">
                El agente incluido no responde en este canal, así que no hay
                interruptor que cambiar. Contesta el equipo desde la Bandeja (o
                tu propio bot por la API).
              </p>
            </div>
          )}
        </section>

        {/* Stepper de etapa */}
        {stages.length > 0 && leadId && (
          <section className="border-b p-4">
            <p className="kicker mb-3">Etapa del pipeline</p>
            <ol>
              {stages.map((s, i) => {
                const done = currentIndex >= 0 && i < currentIndex;
                const current = s.id === currentStageId;
                const tone = stageTone(s.name, s.kind);
                return (
                  <li key={s.id} className="relative flex gap-3 pb-4 last:pb-0">
                    {i < stages.length - 1 && (
                      <span
                        className={cn(
                          "absolute left-[7px] top-4 h-full w-px",
                          done ? tone.line : "bg-border-strong"
                        )}
                      />
                    )}
                    <button
                      onClick={() => void moveToStage(s.id)}
                      aria-label={`Mover a ${s.name}`}
                      className={cn(
                        "relative z-10 mt-0.5 flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full transition-colors after:absolute after:-inset-3 after:content-['']",
                        done && tone.done,
                        current && tone.current,
                        !done && !current && cn("border bg-background hover:border-current", tone.future)
                      )}
                    >
                      {done && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                    </button>
                    <button
                      onClick={() => void moveToStage(s.id)}
                      className={cn(
                        "text-left text-[13px]",
                        current ? cn("font-[650]", tone.label) : "text-text-2 hover:text-foreground"
                      )}
                    >
                      {s.name}
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {/* Ficha: lo que se SABE del lead. Va antes de Notas —lo que alguien
            OPINA— porque es lo que se consulta a mitad de una conversación. */}
        <FichaPanel ficha={ficha} onSave={saveFicha} />

        {/* Notas */}
        <section className="p-4">
          <p className="kicker mb-2">Notas</p>
          <Textarea
            rows={5}
            placeholder="Notas internas sobre este contacto…"
            value={notes}
            disabled={!notesLoaded}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            disabled={savingNotes || !notesLoaded}
            onClick={() => void saveNotes()}
          >
            {savingNotes ? "Guardando…" : "Guardar notas"}
          </Button>

          {noteHistory.length > 0 && (
            <div className="mt-3 border-t pt-3">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-3">
                Historial ({noteHistory.length})
              </p>
              <ul className="space-y-1.5">
                {noteHistory.slice(0, 8).map((entry) => (
                  <li key={entry.id} className={cn(
                    "rounded border-l-2 bg-subtle px-2 py-1.5 text-xs",
                    entry.source === "ai"
                      ? "border-info-soft"
                      : entry.source === "manual"
                        ? "border-warning-soft"
                        : "border-border-strong"
                  )}>
                    <span
                      className={cn(
                        "mr-1.5 rounded px-1 py-0.5 text-[10px] font-semibold",
                        entry.source === "ai"
                          ? "bg-info-tint text-info-text"
                          : entry.source === "manual"
                            ? "bg-warning-tint text-warning-text"
                            : "bg-secondary text-muted-foreground"
                      )}
                    >
                      {entry.source === "ai" ? "IA" : entry.source === "legacy" ? "Antes" : "Manual"}
                    </span>
                    <span className="text-text-3">{new Date(entry.createdAt).toLocaleDateString("es-MX", { day: "numeric", month: "short" })}</span>
                    <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-text-2">{entry.body}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function stageTone(name: string, kind: string): { done: string; current: string; future: string; line: string; label: string } {
  if (kind === "won" || /cliente|ganad|cerrad/i.test(name)) return {
    done: "bg-success text-white", current: "bg-success ring-4 ring-success-soft", future: "border-success text-success", line: "bg-success", label: "text-success-text",
  };
  if (kind === "lost" || /perdid|cancel/i.test(name)) return {
    done: "bg-danger text-white", current: "bg-danger ring-4 ring-danger-soft", future: "border-danger text-danger", line: "bg-danger", label: "text-danger-text",
  };
  if (/humana|atenci[oó]n/i.test(name)) return {
    done: "bg-warning text-white", current: "bg-warning ring-4 ring-warning-soft", future: "border-warning text-warning", line: "bg-warning", label: "text-warning-text",
  };
  if (/interesad|negoci|oferta/i.test(name)) return {
    done: "bg-brand text-brand-fg", current: "bg-brand ring-4 ring-brand-soft", future: "border-brand text-brand", line: "bg-brand", label: "text-brand-text",
  };
  return {
    done: "bg-info text-white", current: "bg-info ring-4 ring-info-soft", future: "border-info text-info", line: "bg-info", label: "text-info",
  };
}
