import type { Currency, Lead, LeadNote, PipelineStage } from "@/types/crm";
import { apiRequest } from "@/lib/crm/property-api";

export interface PipelineStageDto {
  id: string;
  name: PipelineStage;
  position: number;
  kind: "open" | "qualified" | "won" | "lost";
  stageKey: string;
  pipelineKey: string;
}

export interface PipelineBoardDto {
  currency: Currency;
  stages: PipelineStageDto[];
  leads: Array<{
    id: string;
    contactId: string;
    stageId: string;
    stageKey: string;
    stageName: PipelineStage;
    position: number;
    lastActivityAt: string | null;
    createdAt: string;
    amountCents: number | null;
    currency: Currency | null;
    priority: "alta" | "media" | "baja" | null;
    channel: string | null;
    propertyId: string | null;
    advisorUserId: string | null;
    advisorName: string | null;
    contact: { id: string; name: string; phone: string | null; email?: string | null };
  }>;
}

export interface LeadDetailDto {
  lead: {
    id: string;
    contactId: string;
    stageId: string;
    propertyId?: string | null;
    amountCents: number | null;
    currency: Currency | null;
    priority: "alta" | "media" | "baja" | null;
    lastActivityAt: string | null;
    createdAt: string;
    lossReason?: string | null;
    lossNote?: string | null;
  };
  stage: PipelineStageDto;
  contact: { id: string; name: string; phone: string | null; email?: string | null; channel?: string | null };
  advisor?: { id: string; name: string } | null;
  notes: Array<{ id: string; body?: string; text?: string; createdAt: string; author?: string | null; createdBy?: string | null }>;
  history: Array<{ id: string; occurredAt?: string; createdAt?: string; toStageName?: string; fromStageName?: string | null; event?: string }>;
  lossReason?: string | null;
  lossNote?: string | null;
}

const SOURCE_BY_CHANNEL: Record<string, Lead["source"]> = {
  whatsapp: "WhatsApp",
  inmuebles24: "Inmuebles24",
  instagram: "Instagram",
  referido: "Referido",
  sitio_web: "Sitio web",
  facebook: "Referido",
  telefono: "Referido",
  correo: "Sitio web",
};

function sourceFromChannel(channel: string | null | undefined): Lead["source"] {
  return SOURCE_BY_CHANNEL[channel ?? ""] ?? "Referido";
}

function dateOnly(value: string | null | undefined): string {
  return value ? new Date(value).toISOString().slice(0, 10) : "";
}

function initials(name: string): string {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

export function mapBoardLead(item: PipelineBoardDto["leads"][number]): Lead {
  return {
    id: item.id,
    contactId: item.contactId,
    stageId: item.stageId,
    stageKey: item.stageKey,
    position: item.position,
    name: item.contact.name,
    phone: item.contact.phone ?? "",
    email: item.contact.email ?? "",
    avatarInitials: initials(item.contact.name),
    avatarColor: "#1E3A8A",
    source: sourceFromChannel(item.channel),
    propertyId: item.propertyId ?? "",
    advisorId: item.advisorUserId ?? "",
    advisorName: item.advisorName ?? undefined,
    stage: item.stageName,
    lastContactDate: dateOnly(item.lastActivityAt ?? item.createdAt),
    createdAt: item.createdAt,
    potentialValueMXN: (item.amountCents ?? 0) / 100,
    amountCents: item.amountCents,
    currency: item.currency ?? "MXN",
    priority: item.priority ?? undefined,
    followUpStatus: "Al día",
    notes: [],
    history: [],
  };
}

export async function loadPipelineBoard(): Promise<{ stages: PipelineStageDto[]; leads: Lead[]; currency: Currency }> {
  const board = await apiRequest<PipelineBoardDto>("/api/pipeline/board");
  return { stages: board.stages, leads: board.leads.map(mapBoardLead), currency: board.currency };
}

export async function createPipelineLead(input: {
  name: string;
  phone: string;
  email: string | null;
  propertyId: string | null;
  advisorUserId: string;
  stageId: string;
  amountCents: number | null;
  currency: Currency;
  source: Lead["source"];
}) {
  const sourceMap: Record<Lead["source"], string> = {
    WhatsApp: "anuncio",
    Inmuebles24: "anuncio",
    Instagram: "anuncio",
    Referido: "referido",
    "Sitio web": "organico",
  };
  const digits = input.phone.replace(/\D/g, "");
  return apiRequest<{ contact: { id: string }; lead: { id: string } }>("/api/contacts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: input.name,
      phone: digits,
      email: input.email,
      propertyId: input.propertyId,
      advisorUserId: input.advisorUserId,
      stageId: input.stageId,
      pipelineKey: "inmobiliario",
      amountCents: input.amountCents,
      currency: input.currency,
      source: sourceMap[input.source],
      medium: input.source === "WhatsApp" || input.source === "Instagram" ? "red_social" : "otro",
      mediumDetail: input.source === "WhatsApp" ? "whatsapp" : input.source === "Instagram" ? "instagram" : undefined,
    }),
  });
}

const LOSS_REASON_CODES: Record<string, string> = {
  "Presupuesto fuera de rango": "sin_presupuesto",
  "Crédito hipotecario no aprobado": "no_es_perfil",
  "Compró con otra inmobiliaria": "eligio_otro",
  "Cambio de planes o ubicación": "no_es_perfil",
  "Sin respuesta tras 5 intentos": "nunca_contesto",
  "Precio fuera de rango": "precio",
  "Otro": "otro",
};

export async function movePipelineLead(leadId: string, toStageKey: string, lossReason?: string) {
  const losing = toStageKey === "perdido";
  const code = lossReason ? LOSS_REASON_CODES[lossReason] ?? "otro" : undefined;
  return apiRequest(`/api/leads/${encodeURIComponent(leadId)}/${losing ? "perder" : "avanzar"}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(losing ? { lossReason: code, lossNote: lossReason } : { toStageKey }),
  });
}

export async function assignPipelineLead(leadId: string, userId: string) {
  return apiRequest(`/api/leads/${encodeURIComponent(leadId)}/asignar`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId }),
  });
}

export async function addPipelineNote(contactId: string, body: string) {
  return apiRequest<{ noteId: string }>(`/api/contacts/${encodeURIComponent(contactId)}/notes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  });
}

export async function loadPipelineLeadDetail(leadId: string, advisors: Array<{ id: string; name: string }>): Promise<Lead> {
  const detail = await apiRequest<LeadDetailDto>(`/api/leads/${encodeURIComponent(leadId)}`);
  const notes: LeadNote[] = detail.notes.map((note) => ({
    id: note.id,
    date: new Date(note.createdAt).toISOString(),
    author: note.author ?? advisors.find((advisor) => advisor.id === note.createdBy)?.name ?? "Equipo",
    text: note.body ?? note.text ?? "",
  }));
  return {
    id: detail.lead.id,
    contactId: detail.lead.contactId,
    stageId: detail.lead.stageId,
    stageKey: detail.stage.stageKey,
    position: 0,
    name: detail.contact.name,
    phone: detail.contact.phone ?? "",
    email: detail.contact.email ?? "",
    avatarInitials: initials(detail.contact.name),
    avatarColor: "#1E3A8A",
    source: sourceFromChannel(detail.contact.channel),
    propertyId: detail.lead.propertyId ?? "",
    advisorId: detail.advisor?.id ?? "",
    advisorName: detail.advisor?.name ?? undefined,
    stage: detail.stage.name,
    lastContactDate: dateOnly(detail.lead.lastActivityAt ?? detail.lead.createdAt),
    createdAt: detail.lead.createdAt,
    potentialValueMXN: (detail.lead.amountCents ?? 0) / 100,
    amountCents: detail.lead.amountCents,
    currency: detail.lead.currency ?? "MXN",
    priority: detail.lead.priority ?? undefined,
    followUpStatus: "Al día",
    lossReason: detail.lossReason ?? detail.lead.lossReason ?? undefined,
    notes,
    history: detail.history.map((event) => ({
      id: event.id,
      date: new Date(event.occurredAt ?? event.createdAt ?? Date.now()).toISOString(),
      event: event.event ?? (event.fromStageName ? `${event.fromStageName} → ${event.toStageName ?? "Etapa actual"}` : `Ingreso a ${event.toStageName ?? "pipeline"}`),
    })),
  };
}
