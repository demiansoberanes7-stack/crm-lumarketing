import { and, desc, eq, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizarRol, type SesionAutorizacion } from "@/server/permisos/policy";
import {
  findSlot,
  findSlotClash,
  lockBookingSlots,
} from "@/server/agenda/availability";
import { getSettings } from "@/server/agenda/settings";
import { syncBookingEvent } from "@/server/agenda/bookings-sync";
import {
  deleteBookingMeeting,
  ensureBookingDelivery,
  moveBookingMeeting,
} from "@/server/agenda/service";
import { canAccessLead } from "@/server/pipeline-inmobiliario/access";

export const VISITA_KINDS = [
  "visita",
  "segunda_visita",
  "recorrido_virtual",
  "casa_abierta",
] as const;
export type VisitaKind = (typeof VISITA_KINDS)[number];

export const VISITA_STATUSES = [
  "pendiente",
  "aprobada",
  "tentativa",
  "en_curso",
  "retrasada",
  "completada",
  "cancelada",
  "reprogramada",
  "no_se_presento",
  "rechazada",
] as const;
export type VisitaStatus = (typeof VISITA_STATUSES)[number];

const ACTIVE_STATUSES: VisitaStatus[] = [
  "pendiente",
  "aprobada",
  "tentativa",
  "en_curso",
  "retrasada",
  "reprogramada",
];

/** Transiciones permitidas; el cliente recibe esta misma verdad. */
export const VISITA_TRANSITIONS: Record<VisitaStatus, readonly VisitaStatus[]> = {
  pendiente: ["tentativa", "aprobada", "rechazada", "cancelada"],
  tentativa: ["aprobada", "pendiente", "rechazada", "cancelada"],
  aprobada: ["en_curso", "completada", "retrasada", "cancelada", "reprogramada"],
  en_curso: ["completada"],
  retrasada: ["aprobada", "en_curso", "completada", "cancelada", "reprogramada"],
  completada: [],
  cancelada: [],
  reprogramada: ["pendiente", "cancelada"],
  no_se_presento: [],
  rechazada: [],
};

export type VisitaDto = {
  id: string;
  propertyId: string;
  listingId: string | null;
  leadId: string | null;
  contactId: string | null;
  advisorUserId: string | null;
  bookingId: string | null;
  kind: VisitaKind;
  status: VisitaStatus;
  scheduledAt: string;
  durationMinutes: number;
  notes: string | null;
  timezone: string;
  createdAt: string;
};

export type VisitaErrorCode =
  | "invalid"
  | "not_found"
  | "forbidden"
  | "slot_taken"
  | "invalid_transition";

export class VisitaError extends Error {
  constructor(
    public readonly code: VisitaErrorCode,
    message: string
  ) {
    super(message);
    this.name = "VisitaError";
  }
}

function computeEffectiveStatus(
  status: string,
  scheduledAt: Date,
  durationMinutes: number,
  now = new Date()
): VisitaStatus {
  if (status === "aprobada") {
    const endMs = scheduledAt.getTime() + durationMinutes * 60_000;
    if (now.getTime() > endMs) return "retrasada";
  }
  return status as VisitaStatus;
}

function toDto(row: typeof schema.visitaInmobiliaria.$inferSelect, timezone: string): VisitaDto {
  return {
    id: row.id,
    propertyId: row.propertyId,
    listingId: row.listingId,
    leadId: row.leadId,
    contactId: row.contactId,
    advisorUserId: row.advisorUserId,
    bookingId: row.bookingId,
    kind: row.kind as VisitaKind,
    status: computeEffectiveStatus(row.status, row.scheduledAt, row.durationMinutes),
    scheduledAt: row.scheduledAt.toISOString(),
    durationMinutes: row.durationMinutes,
    notes: row.notes,
    timezone,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listVisitas(
  organizationId: string,
  session: SesionAutorizacion
): Promise<VisitaDto[]> {
  const rol = normalizarRol(session.role);
  if (!rol) return [];
  const db = getDb();
  const settings = await getSettings(organizationId);

  const whereClause =
    rol === "asesor"
      ? and(
          scoped(schema.visitaInmobiliaria.organizationId, organizationId),
          eq(schema.visitaInmobiliaria.advisorUserId, session.userId)
        )
      : scoped(schema.visitaInmobiliaria.organizationId, organizationId);

  const rows = await db
    .select()
    .from(schema.visitaInmobiliaria)
    .where(whereClause)
    .orderBy(desc(schema.visitaInmobiliaria.scheduledAt));

  return rows.map((row) => toDto(row, settings.timezone));
}

export type CreateVisitaInput = {
  propertyId: string;
  listingId?: string | null;
  leadId?: string | null;
  contactId?: string | null;
  advisorUserId?: string | null;
  kind: VisitaKind;
  scheduledAt: Date;
  durationMinutes?: number;
  notes?: string | null;
};

/** Una visita y su reserva nacen juntos o no nace ninguna. */
export async function createVisita(
  organizationId: string,
  session: SesionAutorizacion,
  input: CreateVisitaInput
): Promise<{ id: string; bookingId: string }> {
  const rol = normalizarRol(session.role);
  if (!rol || !session.userId) throw new VisitaError("forbidden", "Sin permiso para agendar visitas");
  if (!Number.isFinite(input.scheduledAt.getTime())) {
    throw new VisitaError("invalid", "Instante inválido");
  }
  const durationMinutes = input.durationMinutes ?? 60;
  if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 480) {
    throw new VisitaError("invalid", "La duración debe estar entre 15 y 480 minutos");
  }

  const advisorUserId = rol === "asesor"
    ? session.userId
    : input.advisorUserId ?? session.userId;
  const settings = await getSettings(organizationId, advisorUserId);
  const slot = await findSlot(organizationId, input.scheduledAt.toISOString(), {
    settings,
    userId: advisorUserId,
    durationMinutes,
  });
  if (!slot) throw new VisitaError("slot_taken", "Ese horario no está disponible");

  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const [property] = await tx
      .select({ id: schema.property.id, address: schema.property.address })
      .from(schema.property)
      .where(scoped(schema.property.organizationId, organizationId, and(
        eq(schema.property.id, input.propertyId),
        isNull(schema.property.archivedAt)
      )))
      .limit(1);
    if (!property) throw new VisitaError("not_found", "Propiedad no encontrada");

    if (input.listingId) {
      const [listing] = await tx
        .select({ id: schema.propertyListing.id })
        .from(schema.propertyListing)
        .where(scoped(schema.propertyListing.organizationId, organizationId, and(
          eq(schema.propertyListing.id, input.listingId),
          eq(schema.propertyListing.propertyId, property.id)
        )))
        .limit(1);
      if (!listing) throw new VisitaError("not_found", "Publicación no encontrada para esta propiedad");
    }

    const [membership] = await tx
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(and(
        eq(schema.member.organizationId, organizationId),
        eq(schema.member.userId, advisorUserId),
        isNull(schema.member.suspendedAt)
      ))
      .limit(1);
    if (!membership) throw new VisitaError("not_found", "Asesor no encontrado en esta organización");

    let leadId: string | null = null;
    let contactId: string | null = null;
    if (input.leadId) {
      const [lead] = await tx
        .select({ id: schema.lead.id, contactId: schema.lead.contactId })
        .from(schema.lead)
        .where(scoped(schema.lead.organizationId, organizationId, and(
          eq(schema.lead.id, input.leadId),
          isNull(schema.lead.archivedAt)
        )))
        .limit(1);
      if (!lead) throw new VisitaError("not_found", "Prospecto no encontrado");
      if (rol === "asesor" && !(await canAccessLead({ ...session, organizationId }, lead.id, tx))) {
        throw new VisitaError("forbidden", "Este prospecto está asignado a otro asesor");
      }
      leadId = lead.id;
      contactId = lead.contactId;
    }
    if (input.contactId) {
      const [contact] = await tx
        .select({ id: schema.contact.id })
        .from(schema.contact)
        .where(scoped(schema.contact.organizationId, organizationId,
          eq(schema.contact.id, input.contactId)
        ))
        .limit(1);
      if (!contact) throw new VisitaError("not_found", "Contacto no encontrado");
      if (contactId && contactId !== contact.id) {
        throw new VisitaError("invalid", "El contacto no corresponde al prospecto");
      }
      contactId = contact.id;
    }

    await lockBookingSlots(tx, organizationId);
    const start = new Date(slot.startUtc);
    const end = new Date(slot.endUtc);
    const bookingClash = await findSlotClash(tx, organizationId, {
      startUtc: start,
      endUtc: end,
    });
    const legacyClash = bookingClash ? [bookingClash] : await tx
      .select({ id: schema.visitaInmobiliaria.id })
      .from(schema.visitaInmobiliaria)
      .where(scoped(schema.visitaInmobiliaria.organizationId, organizationId, and(
        inArray(schema.visitaInmobiliaria.status, ACTIVE_STATUSES),
        lt(schema.visitaInmobiliaria.scheduledAt, end),
        sql`${schema.visitaInmobiliaria.scheduledAt} + make_interval(mins => ${schema.visitaInmobiliaria.durationMinutes}) > ${start.toISOString()}::timestamptz`
      )))
      .limit(1);
    if (legacyClash.length) {
      throw new VisitaError("slot_taken", "Ese horario ya tiene una visita");
    }

    const bookingId = newId("booking");
    await tx.insert(schema.booking).values({
      id: bookingId,
      organizationId,
      kind: "session",
      status: "agendada",
      source: "manual",
      contactId,
      leadId,
      userId: advisorUserId,
      scheduledAt: start,
      durationMinutes,
      title: `Visita — ${property.address}`,
      location: property.address,
      connector: settings.connector,
      isTest: false,
      notes: input.notes ?? null,
    });

    const id = newId("visitaInmobiliaria");
    await tx.insert(schema.visitaInmobiliaria).values({
      id,
      organizationId,
      propertyId: property.id,
      listingId: input.listingId ?? null,
      leadId,
      contactId,
      advisorUserId,
      bookingId,
      kind: input.kind,
      status: "pendiente",
      scheduledAt: start,
      durationMinutes,
      notes: input.notes ?? null,
      createdBy: session.userId,
    });
    await tx.insert(schema.visitaInmobiliariaEvento).values({
      id: newId("visitaInmobiliariaEvento"),
      organizationId,
      visitaId: id,
      fromStatus: null,
      toStatus: "pendiente",
      actorUserId: session.userId,
      scheduledAt: start,
      reason: "Cita creada",
    });
    return { id, bookingId };
  });

  // Google/Meet nunca bloquea ni revierte la reserva confirmada.
  await ensureBookingDelivery(organizationId, result.bookingId);
  return result;
}

export async function findVisitaIdByBookingId(
  organizationId: string,
  bookingId: string
): Promise<string | null> {
  const [row] = await getDb()
    .select({ id: schema.visitaInmobiliaria.id })
    .from(schema.visitaInmobiliaria)
    .where(scoped(schema.visitaInmobiliaria.organizationId, organizationId,
      eq(schema.visitaInmobiliaria.bookingId, bookingId)
    ))
    .limit(1);
  return row?.id ?? null;
}

export type TransitionVisitaInput = {
  status: VisitaStatus;
  reason?: string | null;
  scheduledAt?: Date | null;
};

export async function transitionVisitaStatus(
  organizationId: string,
  session: SesionAutorizacion,
  visitaId: string,
  input: TransitionVisitaInput,
  options?: { now?: Date }
): Promise<{ ok: true; bookingId: string | null } | { ok: false; code: VisitaErrorCode; message: string }> {
  const rol = normalizarRol(session.role);
  if (!rol) return { ok: false, code: "forbidden", message: "Sin permiso" };
  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(schema.visitaInmobiliaria)
      .where(scoped(schema.visitaInmobiliaria.organizationId, organizationId,
        eq(schema.visitaInmobiliaria.id, visitaId)
      ))
      .limit(1)
      .for("update");
    if (!existing) return { ok: false as const, code: "not_found" as const, message: "Visita no encontrada" };
    if (rol === "asesor" && existing.advisorUserId !== session.userId) {
      return { ok: false as const, code: "forbidden" as const, message: "Esta visita pertenece a otro asesor" };
    }

    const current = computeEffectiveStatus(existing.status, existing.scheduledAt, existing.durationMinutes, options?.now);
    if (!VISITA_TRANSITIONS[current].includes(input.status)) {
      return { ok: false as const, code: "invalid_transition" as const, message: `No se puede cambiar de ${current} a ${input.status}` };
    }

    const moving = input.status === "reprogramada";
    if (moving && !input.scheduledAt) {
      return { ok: false as const, code: "invalid" as const, message: "Indica la nueva fecha para reprogramar" };
    }
    const nextScheduledAt = moving ? input.scheduledAt! : existing.scheduledAt;
    if (!Number.isFinite(nextScheduledAt.getTime()) || (moving && nextScheduledAt.getTime() <= (options?.now ?? new Date()).getTime())) {
      return { ok: false as const, code: "invalid" as const, message: "La nueva fecha debe ser futura" };
    }
    if (!moving && input.scheduledAt && input.scheduledAt.getTime() !== existing.scheduledAt.getTime()) {
      return { ok: false as const, code: "invalid" as const, message: "Para cambiar la fecha usa el estado reprogramada" };
    }

    if (moving) {
      const settings = await getSettings(organizationId, existing.advisorUserId);
      const slot = await findSlot(organizationId, nextScheduledAt.toISOString(), {
        settings,
        userId: existing.advisorUserId,
        excludeBookingId: existing.bookingId ?? undefined,
        durationMinutes: existing.durationMinutes,
        now: options?.now,
      });
      if (!slot) return { ok: false as const, code: "slot_taken" as const, message: "El nuevo horario no está disponible" };
      await lockBookingSlots(tx, organizationId);
      const start = new Date(slot.startUtc);
      const end = new Date(slot.endUtc);
      const clash = await findSlotClash(tx, organizationId, {
        startUtc: start,
        endUtc: end,
        excludeBookingId: existing.bookingId ?? undefined,
      });
      const visitClash = clash ? [clash] : await tx
        .select({ id: schema.visitaInmobiliaria.id })
        .from(schema.visitaInmobiliaria)
        .where(scoped(schema.visitaInmobiliaria.organizationId, organizationId, and(
          inArray(schema.visitaInmobiliaria.status, ACTIVE_STATUSES),
          ne(schema.visitaInmobiliaria.id, existing.id),
          lt(schema.visitaInmobiliaria.scheduledAt, end),
          sql`${schema.visitaInmobiliaria.scheduledAt} + make_interval(mins => ${schema.visitaInmobiliaria.durationMinutes}) > ${start.toISOString()}::timestamptz`
        )))
        .limit(1);
      if (visitClash.length) return { ok: false as const, code: "slot_taken" as const, message: "El nuevo horario ya tiene una visita" };
      if (existing.bookingId) {
        await tx.update(schema.booking).set({
          scheduledAt: start,
          durationMinutes: existing.durationMinutes,
          updatedAt: new Date(),
        }).where(scoped(schema.booking.organizationId, organizationId,
          eq(schema.booking.id, existing.bookingId)
        ));
      }
    }

    if (existing.bookingId) {
      const bookingStatus = bookingStatusFor(input.status);
      if (bookingStatus) {
        await tx.update(schema.booking).set({ status: bookingStatus, updatedAt: new Date() })
          .where(scoped(schema.booking.organizationId, organizationId,
            eq(schema.booking.id, existing.bookingId)
          ));
      }
    }

    await tx.update(schema.visitaInmobiliaria).set({
      status: input.status,
      scheduledAt: nextScheduledAt,
      updatedAt: new Date(),
    }).where(scoped(schema.visitaInmobiliaria.organizationId, organizationId,
      eq(schema.visitaInmobiliaria.id, existing.id)
    ));
    await tx.insert(schema.visitaInmobiliariaEvento).values({
      id: newId("visitaInmobiliariaEvento"),
      organizationId,
      visitaId,
      fromStatus: existing.status,
      toStatus: input.status,
      actorUserId: session.userId,
      reason: input.reason ?? null,
      scheduledAt: nextScheduledAt,
    });
    return { ok: true as const, bookingId: existing.bookingId };
  });

  if (!result.ok) return result;
  if (result.bookingId) {
    if (input.status === "cancelada" || input.status === "rechazada") {
      await deleteBookingMeeting(organizationId, result.bookingId);
    } else if (input.status === "reprogramada") {
      await moveBookingMeeting(organizationId, result.bookingId);
    } else {
      await syncBookingEvent(organizationId, result.bookingId);
    }
  }
  return result;
}

function bookingStatusFor(status: VisitaStatus): "agendada" | "realizada" | "no_show" | "cancelada" | null {
  if (status === "completada") return "realizada";
  if (status === "no_se_presento") return "no_show";
  if (status === "cancelada" || status === "rechazada") return "cancelada";
  if (status === "reprogramada") return "agendada";
  if (ACTIVE_STATUSES.includes(status)) return "agendada";
  return null;
}
