import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { moveLeadToStage } from "@/server/leads/stage-history";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

/**
 * La oportunidad de la que trata un documento nuevo del contacto: la principal
 * abierta o, si solo hay una abierta, esa. Con varias y ninguna principal no se
 * adivina: queda vacía y lo señala la calidad de datos.
 */
export async function openLeadOf(organizationId: string, contactId: string | null | undefined, db: Db = getDb()): Promise<string | null> {
  if (!contactId) return null;
  const L = schema.lead;
  const S = schema.pipelineStage;
  const rows: { id: string; primary: boolean }[] = await db.select({ id: L.id, primary: L.isPrimary }).from(L)
    .innerJoin(S, and(eq(S.id, L.stageId), eq(S.organizationId, organizationId)))
    .where(scoped(L.organizationId, organizationId, and(eq(L.contactId, contactId), isNull(L.archivedAt), sql`${S.kind} in ('open', 'qualified')`)))
    .orderBy(desc(L.isPrimary), desc(L.createdAt)).limit(3);
  const primaries = rows.filter((row) => row.primary);
  return primaries.length === 1 ? primaries[0]!.id : rows.length === 1 ? rows[0]!.id : null;
}

/**
 * Una venta se concretó (cotización aceptada o negociación cerrada): su
 * oportunidad pasa a Ganado y el contacto queda marcado como cierre. Es la
 * misma puerta que usa el equipo, así que historial, avisos, automatizaciones y
 * reporte a Meta corren igual. Repetirla no cambia nada.
 *
 * Se llama DESPUÉS de guardar la venta: si algo aquí falla, la venta queda y
 * `reconcileSales` lo termina en la siguiente vuelta.
 */
export async function registerSale(input: {
  organizationId: string;
  contactId: string | null;
  leadId?: string | null;
  actorUserId?: string | null;
  occurredAt?: Date;
  /** Total de la venta, para el monto de la oportunidad si no tenía. */
  amount?: { cents: number; currency: string } | null;
}): Promise<"won" | "already" | "no_lead" | "error"> {
  const { organizationId, contactId } = input;
  if (!contactId) return "no_lead";
  const occurredAt = input.occurredAt ?? new Date();
  const db = getDb();
  try {
    const C = schema.contact;
    await db.update(C).set({ closedAt: occurredAt, closedBy: input.actorUserId ?? null, updatedAt: new Date() })
      .where(scoped(C.organizationId, organizationId, and(eq(C.id, contactId), isNull(C.closedAt))));
    (await import("@/server/dashboard/query")).forgetDashboard(organizationId);

    const leadId = input.leadId ?? await openLeadOf(organizationId, contactId);
    if (!leadId) return "no_lead";
    const L = schema.lead;
    const S = schema.pipelineStage;
    const [current] = await db.select({ kind: S.kind, pipeline: S.pipeline, amount: L.amountCents, archivedAt: L.archivedAt }).from(L)
      .innerJoin(S, and(eq(S.id, L.stageId), eq(S.organizationId, organizationId)))
      .where(scoped(L.organizationId, organizationId, and(eq(L.id, leadId), eq(L.contactId, contactId)))).limit(1);
    if (!current || current.archivedAt) return "no_lead";
    if (current.kind === "won") return "already";
    // Primero la etapa ganada de su mismo proceso; si no tiene, la del sistema.
    const [won] = await db.select({ id: S.id }).from(S).where(scoped(S.organizationId, organizationId, eq(S.kind, "won")))
      .orderBy(sql`case ${S.pipeline} when ${current.pipeline} then 0 when 'prospectos' then 1 when 'clientes' then 2 else 3 end`, asc(S.position)).limit(1);
    if (!won) return "no_lead";
    const moved = await moveLeadToStage({
      organizationId, leadId, toStageId: won.id, actorUserId: input.actorUserId ?? null, source: "sistema", occurredAt,
      ...(current.amount === null && input.amount && input.amount.cents > 0 ? { extra: { amountCents: input.amount.cents, currency: input.amount.currency } } : {}),
    });
    return moved.ok ? "won" : "no_lead";
  } catch (error) {
    console.error("[ventas] no se pudo marcar como ganada la oportunidad:", error instanceof Error ? error.message : error);
    return "error";
  }
}

/**
 * Ventas de la última semana cuya oportunidad nunca llegó a Ganado: un corte
 * entre las dos escrituras. Si alguien la movió después a mano, se respeta.
 */
export async function reconcileSales(organizationId: string): Promise<number> {
  const rows = await getDb().execute<{ contact_id: string; lead_id: string; accepted_at: string; total: string; currency: string }>(sql`
    select q.contact_id, q.lead_id, to_char(q.accepted_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as accepted_at, q.total::text as total, q.currency
    from quote q join lead l on l.id = q.lead_id and l.organization_id = ${organizationId} and l.archived_at is null
      join pipeline_stage s on s.id = l.stage_id and s.organization_id = ${organizationId}
    where q.organization_id = ${organizationId} and q.status = 'accepted' and q.contact_id is not null
      and q.accepted_at between (now() at time zone 'UTC') - interval '7 days' and (now() at time zone 'UTC') - interval '2 minutes'
      and s.kind <> 'won'
      and not exists (select 1 from lead_stage_event e where e.organization_id = ${organizationId} and e.lead_id = l.id and e.occurred_at >= q.accepted_at)
    limit 50`);
  let fixed = 0;
  for (const row of rows) {
    const result = await registerSale({ organizationId, contactId: row.contact_id, leadId: row.lead_id, occurredAt: new Date(row.accepted_at), amount: { cents: Number(row.total), currency: row.currency } });
    if (result === "won") fixed += 1;
  }
  return fixed;
}
