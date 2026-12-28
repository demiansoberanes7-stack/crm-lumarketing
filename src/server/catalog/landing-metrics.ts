import { randomBytes } from "node:crypto";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { zonedDateInput } from "@/lib/dates";
import { LANDING_HIDDEN_STATES, landingTypes, landingWhatsapp } from "@/lib/inventory-landing";
import { LANDING_CODE, type LandingHit, type LandingMetrics } from "@/lib/landing-metrics";
import { getBusinessSettings } from "@/server/business-settings";
import type { MyLanding } from "@/lib/inventory-landing";
import { catalogShortPath } from "@/server/catalog/short-links";
import type { LandingBusiness } from "@/server/catalog/inventory-landing";

const A = schema.landingAdvisor;
const S = schema.landingStat;

/** El enlace de cada quien. Se crea la primera vez que abre el inventario. */
export async function myLandingLink(organizationId: string, userId: string): Promise<MyLanding> {
  const [mine, [person], [business]] = await Promise.all([
    advisorCode(organizationId, userId),
    getDb().select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, userId)).limit(1),
    getDb().select({ name: schema.organization.name }).from(schema.organization).where(eq(schema.organization.id, organizationId)).limit(1),
  ]);
  return { ...mine, short: await catalogShortPath(organizationId, business?.name ?? "", { userId, name: person?.name ?? "" }) };
}

/** De quién es una dirección corta. Quien ya no está en el equipo deja de recibir mensajes. */
export async function advisorCodeOf(organizationId: string, userId: string): Promise<string | null> {
  const [member] = await getDb().select({ id: schema.member.id }).from(schema.member).where(scoped(schema.member.organizationId, organizationId, eq(schema.member.userId, userId))).limit(1);
  return member ? (await advisorCode(organizationId, userId)).code : null;
}

/** Clave del asesor asignado a cada propiedad. Las que no tienen, o es de alguien que ya no está, no salen. */
export async function assignedCodes(organizationId: string, productIds: string[]): Promise<Map<string, string>> {
  if (productIds.length === 0) return new Map();
  const P = schema.catalogProduct;
  const rows = await getDb().select({ id: P.id, userId: P.assignedUserId }).from(P).where(scoped(P.organizationId, organizationId, inArray(P.id, productIds)));
  const people = [...new Set(rows.flatMap((row) => row.userId ?? []))];
  const codes = new Map(await Promise.all(people.map(async (userId) => [userId, await advisorCodeOf(organizationId, userId)] as const)));
  return new Map(rows.flatMap((row): [string, string][] => {
    const code = row.userId ? codes.get(row.userId) : null;
    return code ? [[row.id, code]] : [];
  }));
}

export async function advisorCode(organizationId: string, userId: string): Promise<{ code: string; whatsapp: string }> {
  const find = () => getDb().select({ code: A.code, whatsapp: A.whatsapp }).from(A).where(scoped(A.organizationId, organizationId, eq(A.userId, userId))).limit(1);
  const [mine] = await find();
  if (mine) return mine;
  await getDb().insert(A).values({ organizationId, userId, code: randomBytes(5).toString("hex") }).onConflictDoNothing();
  const [created] = await find();
  if (!created) throw new Error("No se pudo crear el enlace del asesor");
  return created;
}

export async function saveMyLandingWhatsapp(organizationId: string, userId: string, whatsapp: string) {
  await advisorCode(organizationId, userId);
  await getDb().update(A).set({ whatsapp }).where(scoped(A.organizationId, organizationId, eq(A.userId, userId)));
  // Un solo WhatsApp por persona: el mismo sale en su perfil, volantes y web.
  if (whatsapp) await getDb().update(schema.advisorPortal).set({ whatsappNumber: whatsapp, updatedAt: new Date() }).where(scoped(schema.advisorPortal.organizationId, organizationId, eq(schema.advisorPortal.userId, userId)));
  return myLandingLink(organizationId, userId);
}

/** De quién es el enlace. Quien ya no está en el equipo deja de recibir mensajes. */
export async function resolveLandingAdvisor(organizationId: string, code: unknown): Promise<{ userId: string; code: string; whatsapp: string } | null> {
  if (typeof code !== "string" || !LANDING_CODE.test(code)) return null;
  const M = schema.member;
  const [row] = await getDb().select({ userId: A.userId, code: A.code, whatsapp: A.whatsapp }).from(A)
    .innerJoin(M, and(eq(M.userId, A.userId), eq(M.organizationId, A.organizationId)))
    .where(scoped(A.organizationId, organizationId, eq(A.code, code))).limit(1);
  return row ? { ...row, whatsapp: landingWhatsapp(row.whatsapp) } : null;
}

/** Suma a la cuenta del día. No se guarda la visita ni nada de quien la hizo. */
export async function recordLandingHit(business: LandingBusiness, hit: LandingHit): Promise<boolean> {
  if (hit.kind === "lectura" && !hit.seconds) return false;
  const P = schema.catalogProduct;
  const [advisor, product, settings] = await Promise.all([
    resolveLandingAdvisor(business.organizationId, hit.advisor),
    hit.product
      ? getDb().select({ id: P.id }).from(P).where(scoped(P.organizationId, business.organizationId, eq(P.id, hit.product), eq(P.available, true), notInArray(P.estado, LANDING_HIDDEN_STATES), inArray(P.tipo, landingTypes(business.mode)))).limit(1)
      : Promise.resolve([]),
    getBusinessSettings(business.organizationId),
  ]);
  // Solo cuenta lo que de verdad está publicado: así nadie llena la tabla con claves inventadas.
  if (hit.product && !product[0]) return false;
  const add = { views: hit.kind === "vista" ? 1 : 0, visitors: hit.kind === "vista" && hit.first ? 1 : 0, whatsappClicks: hit.kind === "whatsapp" ? 1 : 0, readSeconds: hit.kind === "lectura" ? hit.seconds! : 0 };
  await getDb().insert(S).values({ organizationId: business.organizationId, day: zonedDateInput(new Date(), settings.timezone), advisorId: advisor?.userId ?? "", productId: hit.product ?? "", ...add })
    .onConflictDoUpdate({ target: [S.organizationId, S.day, S.advisorId, S.productId], set: {
      views: sql`${S.views} + ${add.views}`, visitors: sql`${S.visitors} + ${add.visitors}`,
      whatsappClicks: sql`${S.whatsappClicks} + ${add.whatsappClicks}`, readSeconds: sql`${S.readSeconds} + ${add.readSeconds}`,
    } });
  return true;
}

const DAYS: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90, "1y": 365 };

/** `advisorId` limita todo a los enlaces de esa persona; null suma los de todos y los que no llevan asesor. */
export async function landingMetrics(organizationId: string, period: string, advisorId: string | null): Promise<Omit<LandingMetrics, "enabled">> {
  const { timezone } = await getBusinessSettings(organizationId);
  const today = zonedDateInput(new Date(), timezone);
  const since = sql`${S.day} > ${today}::date - ${DAYS[period] ?? 30}::int and ${S.day} <= ${today}::date`;
  const where = scoped(S.organizationId, organizationId, since, ...(advisorId ? [eq(S.advisorId, advisorId)] : []));
  const n = (expression: ReturnType<typeof sql>) => sql<number>`coalesce(sum(${expression}), 0)::int`;
  const list = n(sql`case when ${S.productId} = '' then ${S.views} end`);
  const opened = n(sql`case when ${S.productId} <> '' then ${S.views} end`);
  const whatsapp = n(sql`${S.whatsappClicks}`);
  const read = n(sql`case when ${S.productId} <> '' then ${S.readSeconds} end`);
  const db = getDb();
  const P = schema.catalogProduct;
  const [totals, byDay, products, advisors] = await Promise.all([
    db.select({ list, opened, whatsapp, read, visitors: n(sql`${S.visitors}`) }).from(S).where(where),
    db.select({ day: S.day, list, opened, whatsapp }).from(S).where(where).groupBy(S.day).orderBy(S.day),
    db.select({ id: P.id, name: P.name, views: opened, whatsapp, read }).from(S)
      .innerJoin(P, and(eq(P.id, S.productId), eq(P.organizationId, S.organizationId)))
      .where(where).groupBy(P.id, P.name).orderBy(sql`4 desc, 3 desc`).limit(10),
    advisorId ? Promise.resolve([]) : db.select({ name: sql<string>`coalesce(${schema.user.name}, 'Sin asesor')`, list, opened, whatsapp }).from(S)
      .leftJoin(schema.user, eq(schema.user.id, S.advisorId))
      .where(where).groupBy(S.advisorId, schema.user.name).orderBy(sql`4 desc, 3 desc`).limit(12),
  ]);
  const all = totals[0] ?? { list: 0, opened: 0, whatsapp: 0, read: 0, visitors: 0 };
  return {
    totals: { visits: all.list + all.opened, visitors: all.visitors, opened: all.opened, whatsapp: all.whatsapp, averageSeconds: all.opened ? all.read / all.opened : 0, rate: all.opened ? (all.whatsapp / all.opened) * 100 : null },
    byDay: byDay.map((row) => ({ day: row.day, visits: row.list + row.opened, opened: row.opened, whatsapp: row.whatsapp })),
    products: products.map(({ read: seconds, ...row }) => ({ ...row, averageSeconds: row.views ? seconds / row.views : 0 })),
    advisors: advisors.map((row) => ({ name: row.name, visits: row.list + row.opened, opened: row.opened, whatsapp: row.whatsapp })),
  };
}
