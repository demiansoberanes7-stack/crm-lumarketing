import { and, desc, eq, gte, isNotNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { LANDING_HIDDEN_STATES, toLandingItem } from "@/lib/inventory-landing";
import { fillTemplate, postState, proposedText, publishProblem, scheduleProblem, type ChannelStatus, type SocialBoard, type SocialCounts, type SocialPostDto, type SocialPostInput } from "@/lib/social-posts";
import { zonedWallClockToUtc } from "@/lib/time/slots";
import { advisorId, mine } from "@/server/auth/advisor-scope";
import { getBusinessSettings } from "@/server/business-settings";
import { listProductImages, primaryImagesByProducts } from "@/server/catalog/images";
import { propertyPages } from "@/server/catalog/property-pages";
import { getMetaAccess } from "@/server/meta-leads/settings";
import { deletePagePost, describeSocialError } from "./graph";
import { copyProductPhotos, duplicateSocialPhotos, removeSocialPhotos, socialPhotoExists, socialPhotoUrl } from "./media";
import { duplicateSocialVideo } from "./video";
import { pageAccess } from "./publish";
import { getSocialConnection, getSocialTemplates } from "./settings";
import { kickSocialPosts } from "./worker";

const p = schema.socialPost;
const product = schema.catalogProduct;
type Row = typeof p.$inferSelect;
const LIST_LIMIT = 500;
const HISTORY_DAYS = 180;

export class SocialError extends Error {
  constructor(readonly status: 403 | 404 | 409 | 422 | 502, message: string) { super(message); }
}
const missing = () => new SocialError(404, "Esa publicación ya no existe.");
const busy = () => new SocialError(409, "Esa publicación se está enviando. Espera un momento y vuelve a intentarlo.");

/** Un asesor prepara lo suyo; administración ve y publica todo. */
function reachable(session: SessionContext, id: string): SQL {
  const advisor = advisorId(session);
  return scoped(p.organizationId, session.organizationId, eq(p.id, id), advisor ? eq(p.createdBy, advisor) : undefined);
}

/** Lo que una persona puede ver: lo suyo y lo que ya es público. */
const visibleTo = (advisor: string | null) =>
  advisor ? or(eq(p.createdBy, advisor), eq(p.facebookStatus, "published"), eq(p.instagramStatus, "published")) : undefined;

function requireAdmin(session: SessionContext): void {
  if (!canManageTeam(session.role)) throw new SocialError(403, "Solo administración puede publicar o programar. Guárdala como borrador.");
}

const statuses = (row: Row): ChannelStatus[] => [row.facebookStatus, row.instagramStatus];
/** Falló al confirmarla, pero en Facebook ya existe: cambiarla aquí sacaría otra. */
const existsOnFacebook = (row: Row) => row.facebookStatus === "failed" && row.facebookPostId !== null;
/** El video ya se entregó y Facebook lo está preparando: ya no hay qué detener. */
const videoDelivered = (row: Row) => row.video !== null && row.facebookStatus === "scheduled" && row.facebookPostId !== null;
const editable = (row: Row) => !existsOnFacebook(row) && !videoDelivered(row) && !statuses(row).some((status) => status === "published" || status === "sending");

export async function getSocialBoard(session: SessionContext, now = new Date()): Promise<SocialBoard> {
  const { organizationId } = session;
  const advisor = advisorId(session);
  const [rows, { timezone }, connection, access] = await Promise.all([
    getDb().select({ row: p, author: schema.user.name, product: { name: product.name, available: product.available, estado: product.estado } }).from(p)
      .leftJoin(schema.user, eq(schema.user.id, p.createdBy))
      .leftJoin(product, and(eq(product.id, p.productId), eq(product.organizationId, p.organizationId)))
      .where(scoped(p.organizationId, organizationId,
        gte(p.updatedAt, new Date(now.getTime() - HISTORY_DAYS * 86_400_000)),
        // Los borradores ajenos no son de su cartera; lo publicado ya es público.
        visibleTo(advisor)))
      .orderBy(desc(sql`coalesce(${p.scheduledAt}, ${p.createdAt})`), desc(p.id)).limit(LIST_LIMIT),
    getBusinessSettings(organizationId),
    getSocialConnection(organizationId),
    getMetaAccess(organizationId),
  ]);
  const posts = rows.map(({ row, author, product: item }): SocialPostDto => {
    const state = postState(statuses(row), row.scheduledAt, now);
    return {
      id: row.id, kind: row.kind, body: row.body, instagramBody: row.instagramBody, link: row.link, productId: row.productId, productName: item?.name ?? null,
      productGone: state !== "publicada" && item !== null && (!item.available || LANDING_HIDDEN_STATES.includes(item.estado)),
      photos: row.photos.map((file) => ({ file, url: socialPhotoUrl(organizationId, file) })),
      video: row.video ? { file: row.video, url: socialPhotoUrl(organizationId, row.video) } : null,
      scheduledAt: row.scheduledAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(), authorName: author, state,
      channels: {
        facebook: { status: row.facebookStatus, url: row.facebookUrl, error: row.facebookError },
        instagram: { status: row.instagramStatus, url: row.instagramUrl, error: row.instagramError },
      },
      canEdit: editable(row) && (!advisor || (row.createdBy === advisor && state === "borrador")),
    };
  });
  return { posts, timezone, connection, ready: access !== null, canPublish: !advisor, canConnect: session.role === "owner" };
}

/** Propiedades y productos que hoy se ofrecen y esta persona puede ver. */
function offered(session: SessionContext, extra?: SQL): SQL {
  const advisor = advisorId(session);
  return scoped(product.organizationId, session.organizationId, eq(product.available, true),
    notInArray(product.estado, LANDING_HIDDEN_STATES), advisor ? mine.visibleProduct(advisor) : undefined, extra);
}

export async function listSocialProducts(session: SessionContext): Promise<{ id: string; name: string; photo: string | null }[]> {
  const rows = await getDb().select({ id: product.id, name: product.name }).from(product)
    .where(offered(session)).orderBy(desc(product.createdAt), desc(product.id)).limit(LIST_LIMIT);
  const covers = await primaryImagesByProducts(session.organizationId, rows.map((row) => row.id));
  return rows.map((row) => ({ ...row, photo: covers[row.id]?.url ?? null }));
}

/** Lo que se propone al elegir una propiedad: texto, enlace público y sus fotos. */
export async function socialProposal(session: SessionContext, productId: string) {
  const [row] = await getDb().select().from(product).where(offered(session, eq(product.id, productId))).limit(1);
  if (!row) throw new SocialError(404, "Esa propiedad ya no está disponible.");
  const item = toLandingItem(row);
  const [images, pages, templates] = await Promise.all([
    listProductImages(session.organizationId, productId),
    propertyPages(session.organizationId, [row], advisorId(session)).catch((): Awaited<ReturnType<typeof propertyPages>> => ({})),
    getSocialTemplates(session.organizationId),
  ]);
  return {
    body: proposedText(item),
    /** Las plantillas del negocio ya llenas con esta propiedad. */
    templates: templates.map(({ id, name, body }) => ({ id, name, body: fillTemplate(body, item) })),
    link: pages[productId]?.url ?? null,
    photos: [...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((image) => ({ image: image.id, url: image.url })),
  };
}

async function photoFiles(session: SessionContext, input: SocialPostInput): Promise<{ files: string[]; copied: string[] }> {
  if (input.video && !socialPhotoExists(session.organizationId, input.video)) throw new SocialError(422, "El video ya no está disponible. Súbelo de nuevo.");
  const ids = input.photos.flatMap((photo) => ("image" in photo ? [photo.image] : []));
  if (ids.length > 0 && !input.productId) throw new SocialError(422, "Esas fotos son de una propiedad que ya no está elegida.");
  const copies = await copyProductPhotos(session.organizationId, input.productId ?? "", ids, input.kind);
  const copied = [...copies.values()].filter((file): file is string => file !== null);
  const files = input.photos.map((photo) => ("image" in photo ? copies.get(photo.image) ?? null : socialPhotoExists(session.organizationId, photo.file) ? photo.file : null));
  if (files.includes(null)) {
    await removeSocialPhotos(session.organizationId, copied);
    throw new SocialError(422, "Una de las fotos ya no está disponible. Quítala y elige otra.");
  }
  return { files: [...new Set(files as string[])], copied };
}

async function plan(session: SessionContext, input: SocialPostInput, now: Date): Promise<{ status: ChannelStatus; scheduledAt: Date | null; tryAt: Date | null }> {
  if (input.action === "borrador") {
    if (!input.body && input.photos.length === 0 && !input.video) throw new SocialError(422, "Escribe un texto o elige una foto o un video.");
    return { status: "draft", scheduledAt: null, tryAt: null };
  }
  requireAdmin(session);
  const problem = publishProblem(input);
  if (problem) throw new SocialError(422, problem);
  const connection = await getSocialConnection(session.organizationId);
  if (!connection) throw new SocialError(409, "Primero conecta tu página de Facebook.");
  if (input.instagram && !connection.instagramId) throw new SocialError(409, "Tu página no tiene una cuenta de Instagram ligada.");
  if (input.action === "publicar") return { status: "waiting", scheduledAt: null, tryAt: now };
  const { timezone } = await getBusinessSettings(session.organizationId);
  const scheduledAt = input.day && input.time ? zonedWallClockToUtc(input.day, input.time, timezone) : null;
  const late = scheduleProblem(scheduledAt, now);
  if (late) throw new SocialError(422, late);
  return { status: "waiting", scheduledAt, tryAt: now };
}

const channelsOf = (input: SocialPostInput, { status, scheduledAt, tryAt }: Awaited<ReturnType<typeof plan>>) => ({
  scheduledAt,
  facebookStatus: input.facebook ? status : "off" as const,
  facebookTryAt: input.facebook ? (input.kind === "post" && !input.video ? tryAt : scheduledAt ?? tryAt) : null,
  facebookAttempts: 0, facebookError: null, facebookPostId: null, facebookUrl: null,
  instagramStatus: input.instagram ? status : "off" as const,
  // Instagram no programa: el CRM la manda a su hora.
  instagramTryAt: input.instagram ? scheduledAt ?? tryAt : null,
  instagramAttempts: 0, instagramError: null, instagramPostId: null, instagramUrl: null, instagramContainerId: null,
});

export async function createSocialPost(session: SessionContext, input: SocialPostInput, now = new Date()): Promise<string> {
  const { organizationId } = session;
  const same = scoped(p.organizationId, organizationId, eq(p.requestKey, input.requestKey));
  const [repeated] = await getDb().select({ id: p.id }).from(p).where(same).limit(1);
  if (repeated) return repeated.id;
  const when = await plan(session, input, now);
  await checkProduct(session, input.productId);
  const { files, copied } = await photoFiles(session, input);
  const id = newId("socialPost");
  const [row] = await getDb().insert(p).values({
    id, organizationId, createdBy: session.userId, requestKey: input.requestKey, productId: input.productId,
    kind: input.kind, body: input.body, instagramBody: input.instagramBody, link: input.link, photos: files, video: input.video, ...channelsOf(input, when), createdAt: now, updatedAt: now,
  }).onConflictDoNothing().returning({ id: p.id });
  if (!row) {
    // Llegó dos veces a la vez: vale la primera.
    await removeSocialPhotos(organizationId, copied);
    const [first] = await getDb().select({ id: p.id }).from(p).where(same).limit(1);
    if (!first) throw missing();
    return first.id;
  }
  if (when.status === "waiting") kickSocialPosts();
  return id;
}

/**
 * Un borrador nuevo con el texto, las fotos y las redes de otra publicación. Si la
 * propiedad ya no se ofrece, el borrador queda libre y sin su enlace.
 */
export async function reuseSocialPost(session: SessionContext, id: string, requestKey: string, now = new Date()): Promise<string> {
  const { organizationId } = session;
  const same = scoped(p.organizationId, organizationId, eq(p.requestKey, requestKey));
  const [repeated] = await getDb().select({ id: p.id }).from(p).where(same).limit(1);
  if (repeated) return repeated.id;
  const [from] = await getDb().select().from(p).where(scoped(p.organizationId, organizationId, eq(p.id, id), visibleTo(advisorId(session)))).limit(1);
  if (!from) throw missing();
  const [current] = from.productId ? await getDb().select({ id: product.id }).from(product).where(offered(session, eq(product.id, from.productId))).limit(1) : [];
  const photos = await duplicateSocialPhotos(organizationId, from.photos);
  const video = from.video ? await duplicateSocialVideo(organizationId, from.video) : null;
  const [row] = await getDb().insert(p).values({
    id: newId("socialPost"), organizationId, createdBy: session.userId, requestKey, productId: current?.id ?? null,
    kind: from.kind, body: from.body, instagramBody: from.instagramBody, video, link: from.productId && !current ? null : from.link, photos,
    facebookStatus: from.facebookStatus === "off" ? "off" : "draft", instagramStatus: from.instagramStatus === "off" ? "off" : "draft",
    createdAt: now, updatedAt: now,
  }).onConflictDoNothing().returning({ id: p.id });
  if (row) return row.id;
  await removeSocialPhotos(organizationId, video ? [...photos, video] : photos);
  const [first] = await getDb().select({ id: p.id }).from(p).where(same).limit(1);
  if (!first) throw missing();
  return first.id;
}

/** Para el Dashboard. Con una persona elegida, solo lo que ella preparó. */
export async function socialCounts(organizationId: string, range: { from: Date; to: Date }, userId: string | null): Promise<SocialCounts> {
  const out = sql`coalesce(${p.scheduledAt}, ${p.createdAt}) between ${range.from.toISOString()}::timestamp and ${range.to.toISOString()}::timestamp`;
  const [row] = await getDb().select({
    facebook: sql<number>`count(*) filter (where ${p.facebookStatus} = 'published' and ${out})::int`,
    instagram: sql<number>`count(*) filter (where ${p.instagramStatus} = 'published' and ${out})::int`,
    scheduled: sql<number>`count(*) filter (where ${p.scheduledAt} > ${range.to.toISOString()}::timestamp and (${p.facebookStatus} in ('waiting', 'scheduled') or ${p.instagramStatus} = 'waiting'))::int`,
    failed: sql<number>`count(*) filter (where ${p.facebookStatus} = 'failed' or ${p.instagramStatus} = 'failed')::int`,
  }).from(p).where(scoped(p.organizationId, organizationId, userId ? eq(p.createdBy, userId) : undefined));
  return row!;
}

async function checkProduct(session: SessionContext, productId: string | null, current: string | null = null): Promise<void> {
  if (!productId || productId === current) return;
  const [row] = await getDb().select({ id: product.id }).from(product).where(offered(session, eq(product.id, productId))).limit(1);
  if (!row) throw new SocialError(422, "Esa propiedad ya no está disponible.");
}

async function load(session: SessionContext, id: string): Promise<Row> {
  const [row] = await getDb().select().from(p).where(reachable(session, id)).limit(1);
  if (!row) throw missing();
  return row;
}

export async function updateSocialPost(session: SessionContext, id: string, input: SocialPostInput, now = new Date()): Promise<void> {
  const current = await load(session, id);
  if (statuses(current).includes("published")) throw new SocialError(409, "Ya se publicó. Para cambiarla, edítala en Facebook o Instagram.");
  if (existsOnFacebook(current)) throw new SocialError(409, "Esa publicación ya está en Facebook. Toca «Reintentar» para confirmar si salió.");
  if (!editable(current)) throw busy();
  if (postState(statuses(current), current.scheduledAt, now) !== "borrador") requireAdmin(session);
  const when = await plan(session, input, now);
  await checkProduct(session, input.productId, current.productId);
  const { files, copied } = await photoFiles(session, input);
  let updated: { id: string }[] = [];
  try {
    await withdraw(session, id, now);
    updated = await getDb().update(p).set({
      productId: input.productId, kind: input.kind, body: input.body, instagramBody: input.instagramBody, link: input.link, photos: files, video: input.video, ...channelsOf(input, when), updatedAt: now,
    }).where(and(reachable(session, id), ...idle)).returning({ id: p.id });
  } finally {
    if (updated.length === 0) await removeSocialPhotos(session.organizationId, copied);
  }
  if (updated.length === 0) throw busy();
  await removeSocialPhotos(session.organizationId, [...current.photos.filter((file) => !files.includes(file)), ...(current.video && current.video !== input.video ? [current.video] : [])]);
  if (when.status === "waiting") kickSocialPosts();
}

/** Nadie la tiene tomada ni está por salir. */
const idle = [
  notInArray(p.facebookStatus, ["waiting", "sending", "scheduled", "published"]),
  notInArray(p.instagramStatus, ["waiting", "sending", "published"]),
];

/**
 * Regresa a borrador lo que estaba programado. Primero se toma la fila, después
 * se borra en Meta: si Meta no contesta, todo queda como estaba.
 */
async function withdraw(session: SessionContext, id: string, now: Date): Promise<void> {
  const before = await getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(p).where(reachable(session, id)).limit(1).for("update");
    if (!row) throw missing();
    if (statuses(row).includes("sending")) throw busy();
    if (videoDelivered(row)) throw busy();
    // Meta la publica sola a su hora: ya no se puede asegurar que alcance a detenerse.
    if (row.facebookStatus === "scheduled" && row.scheduledAt && row.scheduledAt <= now) throw busy();
    await tx.update(p).set({
      ...(row.facebookStatus === "scheduled" ? { facebookStatus: "sending", facebookTryAt: new Date(now.getTime() + 5 * 60_000) }
        : row.facebookStatus === "waiting" ? { facebookStatus: "draft", facebookTryAt: null } : {}),
      ...(row.instagramStatus === "waiting" ? { instagramStatus: "draft", instagramTryAt: null, instagramContainerId: null } : {}),
      updatedAt: now,
    }).where(reachable(session, id));
    return row;
  });
  if (before.facebookStatus !== "scheduled" || !before.facebookPostId) return;
  try {
    const access = await pageAccess(session.organizationId);
    await deletePagePost(access.token, before.facebookPostId);
  } catch (error) {
    await getDb().update(p).set({
      facebookStatus: "scheduled", facebookTryAt: before.facebookTryAt,
      instagramStatus: before.instagramStatus, instagramTryAt: before.instagramTryAt, instagramContainerId: before.instagramContainerId,
    }).where(reachable(session, id));
    throw new SocialError(502, `Sigue programada en Facebook. ${describeSocialError(error)}`);
  }
  await getDb().update(p).set({ facebookStatus: "draft", facebookPostId: null, facebookTryAt: null }).where(reachable(session, id));
}

/** Cancela lo programado y lo deja como borrador. */
export async function cancelSocialPost(session: SessionContext, id: string, now = new Date()): Promise<void> {
  requireAdmin(session);
  const row = await load(session, id);
  if (!statuses(row).some((status) => status === "waiting" || status === "scheduled")) throw new SocialError(409, "Esa publicación no está programada.");
  await withdraw(session, id, now);
  await getDb().update(p).set({ scheduledAt: null, updatedAt: now }).where(and(reachable(session, id), ...idle));
}

/** Vuelve a mandar solo lo que falló. Lo que ya salió no se repite. */
export async function retrySocialPost(session: SessionContext, id: string, now = new Date()): Promise<void> {
  requireAdmin(session);
  await load(session, id);
  if (!await getSocialConnection(session.organizationId)) throw new SocialError(409, "Primero conecta tu página de Facebook.");
  await getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(p).where(reachable(session, id)).limit(1).for("update");
    if (!row) throw missing();
    if (!statuses(row).includes("failed")) throw new SocialError(409, "Esa publicación no tiene errores por reintentar.");
    const ahead = row.scheduledAt && row.scheduledAt > now ? row.scheduledAt : null;
    await tx.update(p).set({
      // Si la hora ya pasó, sale ahora.
      scheduledAt: ahead ?? (statuses(row).some((status) => status === "published" || status === "scheduled") ? row.scheduledAt : null),
      // Con número de Facebook ya existe allá: se confirma, no se manda otra.
      ...(row.facebookStatus === "failed" ? { facebookStatus: row.facebookPostId ? "scheduled" : "waiting", facebookTryAt: (row.kind !== "post" || row.video) && !row.facebookPostId ? ahead ?? now : now, facebookAttempts: 0, facebookError: null } : {}),
      ...(row.instagramStatus === "failed" ? { instagramStatus: "waiting", instagramTryAt: ahead ?? now, instagramAttempts: 0, instagramError: null } : {}),
      updatedAt: now,
    }).where(reachable(session, id));
  });
  kickSocialPosts();
}

/** La quita del CRM. Lo ya publicado se queda en Facebook e Instagram. */
export async function deleteSocialPost(session: SessionContext, id: string, now = new Date()): Promise<void> {
  const current = await load(session, id);
  const state = postState(statuses(current), current.scheduledAt, now);
  if (state !== "borrador") requireAdmin(session);
  if (state !== "publicada") await withdraw(session, id, now);
  const rows = await getDb().delete(p).where(and(reachable(session, id),
    notInArray(p.facebookStatus, ["waiting", "sending", "scheduled"]), notInArray(p.instagramStatus, ["waiting", "sending"])))
    .returning({ photos: p.photos, video: p.video });
  if (!rows[0]) throw busy();
  await removeSocialPhotos(session.organizationId, [...rows[0].photos, ...(rows[0].video ? [rows[0].video] : [])]);
}

/** Lo que falta por salir en esta conexión: no se puede desconectar en silencio. */
export async function pendingSocialPosts(organizationId: string): Promise<number> {
  const [row] = await getDb().select({ total: sql<number>`count(*)::int` }).from(p)
    .where(scoped(p.organizationId, organizationId, or(isNotNull(p.facebookTryAt), isNotNull(p.instagramTryAt))));
  return row?.total ?? 0;
}
