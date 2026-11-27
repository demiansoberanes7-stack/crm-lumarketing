import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizarRol, type SesionAutorizacion } from "@/server/permisos/policy";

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

export type VisitaDto = {
  id: string;
  propertyId: string;
  listingId: string | null;
  leadId: string | null;
  contactId: string | null;
  advisorUserId: string | null;
  kind: VisitaKind;
  status: VisitaStatus;
  scheduledAt: string;
  durationMinutes: number;
  notes: string | null;
  createdAt: string;
};

function computeEffectiveStatus(status: string, scheduledAt: Date, durationMinutes: number): VisitaStatus {
  if (status === "aprobada") {
    const endMs = scheduledAt.getTime() + durationMinutes * 60_000;
    if (Date.now() > endMs) return "retrasada";
  }
  return status as VisitaStatus;
}

export async function listVisitas(
  organizationId: string,
  session: SesionAutorizacion
): Promise<VisitaDto[]> {
  const rol = normalizarRol(session.role);
  if (!rol) return [];
  const db = getDb();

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

  return rows.map((r) => ({
    id: r.id,
    propertyId: r.propertyId,
    listingId: r.listingId,
    leadId: r.leadId,
    contactId: r.contactId,
    advisorUserId: r.advisorUserId,
    kind: r.kind as VisitaKind,
    status: computeEffectiveStatus(r.status, r.scheduledAt, r.durationMinutes),
    scheduledAt: r.scheduledAt.toISOString(),
    durationMinutes: r.durationMinutes,
    notes: r.notes,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createVisita(
  organizationId: string,
  actorUserId: string,
  input: {
    propertyId: string;
    listingId?: string | null;
    leadId?: string | null;
    contactId?: string | null;
    advisorUserId?: string | null;
    kind: VisitaKind;
    scheduledAt: Date;
    durationMinutes?: number;
    notes?: string | null;
  }
): Promise<string> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const id = newId("visitaInmobiliaria");
    await tx.insert(schema.visitaInmobiliaria).values({
      id,
      organizationId,
      propertyId: input.propertyId,
      listingId: input.listingId ?? null,
      leadId: input.leadId ?? null,
      contactId: input.contactId ?? null,
      advisorUserId: input.advisorUserId ?? actorUserId,
      kind: input.kind,
      status: "pendiente",
      scheduledAt: input.scheduledAt,
      durationMinutes: input.durationMinutes ?? 60,
      notes: input.notes ?? null,
      createdBy: actorUserId,
    });
    await tx.insert(schema.visitaInmobiliariaEvento).values({
      id: newId("visitaInmobiliariaEvento"),
      organizationId,
      visitaId: id,
      fromStatus: null,
      toStatus: "pendiente",
      actorUserId,
      scheduledAt: input.scheduledAt,
      reason: "Cita creada",
    });
    return id;
  });
}

export async function transitionVisitaStatus(
  organizationId: string,
  session: SesionAutorizacion,
  visitaId: string,
  input: { status: VisitaStatus; reason?: string | null; scheduledAt?: Date | null }
): Promise<{ ok: boolean; status?: number }> {
  const rol = normalizarRol(session.role);
  if (!rol) return { ok: false, status: 403 };
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(schema.visitaInmobiliaria)
      .where(
        and(
          scoped(schema.visitaInmobiliaria.organizationId, organizationId),
          eq(schema.visitaInmobiliaria.id, visitaId)
        )
      )
      .limit(1);
    if (!existing) return { ok: false, status: 404 };
    if (rol === "asesor" && existing.advisorUserId !== session.userId) {
      return { ok: false, status: 403 };
    }

    const nextScheduledAt = input.scheduledAt ?? existing.scheduledAt;
    await tx
      .update(schema.visitaInmobiliaria)
      .set({
        status: input.status,
        scheduledAt: nextScheduledAt,
        updatedAt: new Date(),
      })
      .where(
        and(
          scoped(schema.visitaInmobiliaria.organizationId, organizationId),
          eq(schema.visitaInmobiliaria.id, visitaId)
        )
      );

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

    return { ok: true };
  });
}
