import { withManager } from "@/server/auth/advisor-scope";
import { apiError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { schema } from "@/lib/db";
import { eq, gte, lte, isNull, sql } from "drizzle-orm";
import { scoped } from "@/lib/db/tenant";
import { newId } from "@/lib/db/ids";
import { z } from "zod";

export const dynamic = "force-dynamic";

const googleAdsMetricCreateSchema = z.object({
  campaignId: z.string().min(1).max(255),
  adGroupId: z.string().max(255).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  impressions: z.number().int().min(0).max(2147483647).default(0),
  clicks: z.number().int().min(0).max(2147483647).default(0),
  costCents: z.number().int().min(0).max(100_000_000_000).default(0),
  conversions: z.number().int().min(0).max(2147483647).default(0),
  currency: z.string().max(10).default("MXN"),
});

/**
 * Métricas de Google Ads.
 * GET  /api/google-ads/metrics?from=2024-01-01&to=2024-12-31&campaignId=xxx
 * POST /api/google-ads/metrics  → upsert métricas
 */
export const GET = withManager(async (session, req: Request) => {
  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const campaignId = url.searchParams.get("campaignId")?.trim() || null;

  if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    return apiError(422, "invalid_date", "Fecha 'from' inválida (YYYY-MM-DD)");
  }
  if (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return apiError(422, "invalid_date", "Fecha 'to' inválida (YYYY-MM-DD)");
  }

  const db = getDb();
  const conditions = [];
  if (from) conditions.push(gte(schema.googleAdsMetric.date, from));
  if (to) conditions.push(lte(schema.googleAdsMetric.date, to));
  if (campaignId) conditions.push(eq(schema.googleAdsMetric.campaignId, campaignId));

  const metrics = await db
    .select()
    .from(schema.googleAdsMetric)
    .where(
      scoped(schema.googleAdsMetric.organizationId, session.organizationId, ...conditions)
    )
    .orderBy(schema.googleAdsMetric.date)
    .limit(1000);

  return Response.json({ metrics });
});

export const POST = withManager(async (session, req: Request) => {
  const body = await req.json().catch(() => null);
  const parsed = googleAdsMetricCreateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(422, "invalid_body", parsed.error.issues[0]?.message ?? "Datos inválidos");
  }

  const db = getDb();
  const { campaignId, adGroupId, date, impressions, clicks, costCents, conversions, currency } = parsed.data;
  const orgId = session.organizationId;

  // Dos capturas a la vez del mismo día esperan turno: la segunda ya ve la fila
  // de la primera y la actualiza. `google_ads_metric_day_uq` es la última defensa.
  const metric = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${orgId}:${campaignId}:${adGroupId ?? ""}:${date}`}))`);
    const [existing] = await tx
      .select({ id: schema.googleAdsMetric.id })
      .from(schema.googleAdsMetric)
      .where(
        scoped(
          schema.googleAdsMetric.organizationId,
          orgId,
          eq(schema.googleAdsMetric.campaignId, campaignId),
          eq(schema.googleAdsMetric.date, date),
          // eq(col, null) genera "= NULL" que nunca matchea en SQL: adGroupId
          // es opcional y la mayoría de las métricas vienen a nivel campaña.
          adGroupId ? eq(schema.googleAdsMetric.adGroupId, adGroupId) : isNull(schema.googleAdsMetric.adGroupId)
        )
      )
      .orderBy(schema.googleAdsMetric.id)
      .limit(1)
      .for("update");

    if (existing) {
      await tx
        .update(schema.googleAdsMetric)
        .set({ impressions, clicks, costCents, conversions, currency, updatedAt: new Date() })
        .where(scoped(schema.googleAdsMetric.organizationId, orgId, eq(schema.googleAdsMetric.id, existing.id)));
      const [updated] = await tx
        .select()
        .from(schema.googleAdsMetric)
        .where(scoped(schema.googleAdsMetric.organizationId, orgId, eq(schema.googleAdsMetric.id, existing.id)))
        .limit(1);
      return updated;
    }

    const id = newId("googleAdsMetric");
    await tx.insert(schema.googleAdsMetric).values({
      id,
      organizationId: orgId,
      campaignId,
      adGroupId: adGroupId ?? null,
      date,
      impressions,
      clicks,
      costCents,
      conversions,
      currency,
    });
    const [inserted] = await tx
      .select()
      .from(schema.googleAdsMetric)
      .where(scoped(schema.googleAdsMetric.organizationId, orgId, eq(schema.googleAdsMetric.id, id)))
      .limit(1);
    return inserted;
  });

  return Response.json({ metric }, { status: 201 });
});
