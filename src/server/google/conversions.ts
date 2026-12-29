import { and, asc, desc, eq, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { GOOGLE_RESULT_SERVICES, type GoogleFailure, type GoogleResultService } from "@/lib/google-services";
import { formLeadStageFor } from "@/server/meta-leads/events";
import { conversionDestination } from "./ads";
import { googleApi } from "./api";
import { GoogleError, markSynced, serviceLink } from "./connections";
import type { GoogleReport } from "./services";

/**
 * Resultados de vuelta a Google Ads (Data Manager API). Mover la oportunidad
 * solo anota; el envío va aparte, con reintentos. Hacia Google viajan el
 * identificador de su propio clic, la fecha y el monto: ningún dato personal.
 */
const G = schema.googleConversion;
type Row = typeof G.$inferSelect;

/** Lo mandado no se puede retirar: una hora para corregir un arrastre equivocado. */
const GRACE_MS = 60 * 60_000;
/** Mientras un proceso lo envía, nadie más lo toma. */
const CLAIM_MS = 10 * 60_000;
/** Google ya no reconoce un clic con más de 90 días. */
const CLICK_DAYS = 90;
const MAX_ATTEMPTS = 5;
const RETRY_MINUTES = [15, 60, 4 * 60, 12 * 60];
/** Google procesa por su cuenta: se le pregunta cómo le fue, hasta por tres días. */
const CHECK_MS = 60 * 60_000;
const CHECK_MAX_MS = 3 * 86_400_000;

/** Quien ya es cliente también fue calificado. */
const REACHED = { nuevo: [], calificado: ["ads-calificados"], cliente: ["ads-calificados", "ads-ventas"] } as const satisfies Record<string, readonly GoogleResultService[]>;

/** Lo que alcanzó la oportunidad según su etapa de ahora. */
async function reachedNow(organizationId: string, leadId: string): Promise<{ contactId: string; services: readonly GoogleResultService[] } | null> {
  const S = schema.pipelineStage;
  const L = schema.lead;
  const db = getDb();
  const [lead] = await db.select({ contactId: L.contactId, stageId: L.stageId, pipeline: S.pipeline }).from(L)
    .innerJoin(S, and(eq(S.id, L.stageId), eq(S.organizationId, L.organizationId))).where(scoped(L.organizationId, organizationId, eq(L.id, leadId))).limit(1);
  if (!lead) return null;
  const stages = await db.select({ id: S.id, kind: S.kind, position: S.position }).from(S).where(scoped(S.organizationId, organizationId, eq(S.pipeline, lead.pipeline)));
  const stage = formLeadStageFor(stages, lead.stageId);
  return { contactId: lead.contactId, services: stage ? REACHED[stage] : [] };
}

/** Lo que vale la venta: lo que se va a cobrar por el cierre; sin cierre, el monto de la oportunidad. */
async function saleValue(organizationId: string, leadId: string): Promise<{ cents: number | null; currency: string | null }> {
  const [row] = await getDb().execute<{ cents: number | null; currency: string | null }>(sql`
    select case when k.id is null then l.amount_cents else (select sum(h.total_amount) from charge h where h.organization_id = ${organizationId} and h.closing_id = k.id and h.status <> 'cancelado') end::float8 as cents,
      coalesce(k.currency, l.currency) as currency
    from lead l left join lateral (select c.id, c.currency from closing c where c.organization_id = ${organizationId} and c.lead_id = l.id and c.voided_at is null order by c.closed_at desc limit 1) k on true
    where l.organization_id = ${organizationId} and l.id = ${leadId}`);
  return { cents: row?.cents ? Math.round(row.cents) : null, currency: row?.currency ?? null };
}

/** Nunca lanza: mover una oportunidad no puede fallar por esto. */
export async function queueGoogleConversions(organizationId: string, leadId: string, now = new Date()): Promise<void> {
  try {
    const active = await getDb().select({ service: schema.googleServiceLink.service }).from(schema.googleServiceLink)
      .where(scoped(schema.googleServiceLink.organizationId, organizationId, and(inArray(schema.googleServiceLink.service, [...GOOGLE_RESULT_SERVICES]), sql`${schema.googleServiceLink.resourceId} is not null`)));
    if (!active.length) return;
    const reached = await reachedNow(organizationId, leadId);
    const services = reached?.services.filter((service) => active.some((row) => row.service === service)) ?? [];
    if (!reached || !services.length) return;
    // El último clic de Google de esa persona, también si llegó con otra ficha confirmada como suya. Las conversaciones de prueba no cuentan.
    const [click] = await getDb().execute<{ id: string; type: string }>(sql`
      select a.click_id as id, a.click_id_type as type from attribution_event a
      where a.organization_id = ${organizationId} and a.click_id is not null and a.click_id_type in ('gclid', 'gbraid', 'wbraid')
        and a.occurred_at > ${new Date(now.getTime() - CLICK_DAYS * 86_400_000).toISOString()}::timestamp
        and (a.contact_id = ${reached.contactId} or a.contact_id in (
          select case when m.contact_a_id = ${reached.contactId} then m.contact_b_id else m.contact_a_id end from contact_match m
          where m.organization_id = ${organizationId} and m.decision = 'misma_persona' and ${reached.contactId} in (m.contact_a_id, m.contact_b_id)))
        and not exists (select 1 from conversation t where t.organization_id = ${organizationId} and t.contact_id = ${reached.contactId} and t.is_test = true)
      order by a.occurred_at desc limit 1`);
    if (!click) return;
    await getDb().insert(G).values(services.map((service) => ({
      id: newId("googleConversion"), organizationId, leadId, service, clickId: click.id, clickIdType: click.type, occurredAt: now, nextRunAt: new Date(now.getTime() + GRACE_MS),
    }))).onConflictDoUpdate({
      // Se movió por error, regresó y ahora sí es cierto: vuelve a la fila. Lo ya enviado no se repite.
      target: [G.organizationId, G.leadId, G.service],
      set: { status: "pending", attempts: 0, error: null, occurredAt: now, nextRunAt: new Date(now.getTime() + GRACE_MS) },
      setWhere: eq(G.status, "skipped"),
    });
  } catch (error) {
    console.error("[google-ads] no se pudo anotar el resultado:", error instanceof Error ? error.message : error);
  }
}

/** Forma exacta que pide Google. Pura, para fijarla en una prueba. */
export function buildIngest(row: Pick<Row, "id" | "clickId" | "clickIdType" | "occurredAt" | "valueCents" | "currency">, resourceId: string) {
  return {
    destinations: [conversionDestination(resourceId)],
    events: [{
      // El mismo en cada reintento: con él Google reconoce que es la misma venta.
      transactionId: row.id,
      eventTimestamp: row.occurredAt.toISOString(),
      eventSource: "WEB",
      adIdentifiers: { [row.clickIdType]: row.clickId },
      // Sin monto se omite: un cero le enseñaría a Google que la venta no vale nada.
      ...(row.valueCents && row.currency ? { conversionValue: row.valueCents / 100, currency: row.currency } : {}),
    }],
  };
}

/** Cuándo volver a intentar, o null si ya no tiene caso. */
export function nextTry(failure: GoogleFailure | null, attempts: number, now = new Date()): Date | null {
  if (attempts >= MAX_ATTEMPTS || failure === "not_found") return null;
  return new Date(now.getTime() + (RETRY_MINUTES[attempts - 1] ?? 24 * 60) * 60_000);
}

const save = (row: Row, values: Partial<typeof G.$inferInsert>) =>
  getDb().update(G).set({ nextRunAt: null, ...values }).where(scoped(G.organizationId, row.organizationId, eq(G.id, row.id)));

async function deliver(row: Row, now: Date): Promise<void> {
  const { organizationId } = row;
  const service = row.service as GoogleResultService;
  const link = await serviceLink(organizationId, service);
  if (!link?.resourceId) return void (await save(row, { status: "skipped", error: "La conexión se quitó antes de enviarlo." }));
  if (!(await reachedNow(organizationId, row.leadId))?.services.includes(service)) return void (await save(row, { status: "skipped", error: "La oportunidad cambió de etapa antes de enviarse." }));
  const value = service === "ads-ventas" ? await saleValue(organizationId, row.leadId) : { cents: null, currency: null };
  const attempts = row.attempts + 1;
  try {
    const answer = await googleApi<{ requestId?: string }>({ organizationId, connectionId: link.connectionId, service }, "manager", "/v1/events:ingest", buildIngest({ ...row, valueCents: value.cents, currency: value.currency }, link.resourceId));
    await save(row, { status: "sent", attempts, valueCents: value.cents, currency: value.currency, requestId: answer.requestId ?? null, sentAt: now, error: null, nextRunAt: answer.requestId ? new Date(now.getTime() + CHECK_MS) : null });
    await markSynced(organizationId, service);
  } catch (error) {
    const again = nextTry(error instanceof GoogleError ? error.code : null, attempts, now);
    await save(row, { status: again ? "pending" : "failed", attempts, nextRunAt: again, error: (error instanceof GoogleError ? error.message : "Google no respondió.").slice(0, 500) });
  }
}

type Status = { requestStatusPerDestination?: { requestStatus?: string; errorInfo?: { errorCounts?: { reason?: string }[] } }[] };
/** «Recibido» no es «contado»: Google revisa después y puede rechazarlo. */
async function verify(row: Row, now: Date): Promise<void> {
  const service = row.service as GoogleResultService;
  const link = await serviceLink(row.organizationId, service);
  if (!link || !row.requestId) return void (await save(row, {}));
  const expired = now.getTime() - (row.sentAt ?? row.createdAt).getTime() > CHECK_MAX_MS;
  const later = expired ? null : new Date(now.getTime() + CHECK_MS * 3);
  const answer = await googleApi<Status>({ organizationId: row.organizationId, connectionId: link.connectionId, service }, "manager", `/v1/requestStatus:retrieve?requestId=${encodeURIComponent(row.requestId)}`).catch(() => null);
  const result = answer?.requestStatusPerDestination?.[0];
  if (result?.requestStatus === "SUCCESS") await save(row, { status: "accepted" });
  else if (result?.requestStatus === "FAILED" || result?.requestStatus === "PARTIAL_SUCCESS") {
    const reasons = (result.errorInfo?.errorCounts ?? []).map((item) => item.reason).filter(Boolean).join(", ");
    await save(row, { status: "failed", error: `Google lo rechazó${reasons ? `: ${reasons}` : ""}.`.slice(0, 500) });
  } else await save(row, { nextRunAt: later });
}

/** Tomar la fila y correr su hora es una sola escritura: dos procesos no la envían a la vez. */
export async function sendDueGoogleConversions(now = new Date(), limit = 50): Promise<number> {
  const db = getDb();
  const due = db.select({ id: G.id }).from(G).where(lte(G.nextRunAt, now)).orderBy(asc(G.nextRunAt)).limit(limit);
  const rows = await db.update(G).set({ nextRunAt: new Date(now.getTime() + CLAIM_MS) }).where(and(inArray(G.id, due), lte(G.nextRunAt, now))).returning();
  for (const row of rows) await (row.status === "sent" ? verify(row, now) : deliver(row, now)).catch((error) => console.warn(`[google-ads] resultado ${row.id}:`, error instanceof Error ? error.message : error));
  return rows.length;
}

/** «Ver cifras» de estas tarjetas: qué se mandó y qué no, y por qué. */
export async function resultsReport(organizationId: string, service: GoogleResultService, days: number, now = Date.now()): Promise<GoogleReport> {
  const DAY = 86_400_000;
  const [to, from, before] = [new Date(now), new Date(now - days * DAY), new Date(now - 2 * days * DAY)];
  const mine = (...rest: Parameters<typeof and>) => scoped(G.organizationId, organizationId, and(eq(G.service, service), ...rest));
  const count = async (start: Date, end: Date) => {
    const rows = await getDb().select({ status: G.status, total: sql<number>`count(*)::int` }).from(G).where(mine(gte(G.createdAt, start), lt(G.createdAt, end))).groupBy(G.status);
    return (...statuses: string[]) => rows.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row.total, 0);
  };
  const [current, previous, failed] = await Promise.all([
    count(from, to), count(before, from),
    getDb().select({ error: G.error, total: sql<number>`count(*)::int`, last: sql<string>`max(${G.createdAt})::date::text` }).from(G)
      .where(mine(gte(G.createdAt, from), inArray(G.status, ["failed", "skipped", "pending"]), sql`${G.error} is not null`)).groupBy(G.error).orderBy(desc(sql`count(*)`)).limit(8),
  ]);
  const total = (label: string, ...statuses: string[]) => ({ label, value: current(...statuses), before: previous(...statuses), kind: "number" as const });
  return {
    from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10),
    totals: [total("Google las contó", "accepted"), total("Enviadas, en revisión", "sent"), total("Por enviar", "pending"), total("No se contaron", "failed", "skipped")],
    tables: [{ title: "Qué pasó con las que faltan", unit: "resultados", rows: failed.map((row) => ({ name: row.error ?? "", value: row.total, extra: `La última, ${row.last}` })) }],
  };
}
