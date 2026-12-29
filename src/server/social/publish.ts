import { and, asc, inArray, lte, eq, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { SOCIAL_CHANNELS, trackedLink, type SocialChannel, type SocialConnection } from "@/lib/social-posts";
import { getMetaAccess } from "@/server/meta-leads/settings";
import { readPageToken } from "@/server/meta-leads/graph";
import { recordEvent } from "@/server/notifications/events";
import {
  createInstagramContainer, createPagePost, createPageVideo, describeSocialError, isAmbiguous, isMissing, isTransient,
  publishInstagram, publishPageMoment, publishPagePhotoStory, readInstagramContainer, readPageMoment, readPagePost, readPageVideo, readPermalink,
  uploadPageMoment, uploadPagePhotos,
} from "./graph";
import { socialPhotoUrl } from "./media";
import { getSocialConnection } from "./settings";

const p = schema.socialPost;
type Row = typeof p.$inferSelect;

const MINUTE = 60_000;
/** Lo que se le espera a quien tomó una publicación antes de darlo por caído. */
const CLAIM_MS = 10 * MINUTE;
/** Más tarde que esto ya no se publica sola: pudo perder sentido. */
const LATE_MS = 60 * MINUTE;
/** Meta exige 10 minutos; con menos, el CRM la manda a su hora. */
const META_SCHEDULE_MS = 11 * MINUTE;
const RETRY_MS = [10_000, 30_000, MINUTE, MINUTE, 2 * MINUTE, 5 * MINUTE, 5 * MINUTE, 10 * MINUTE];

const UNSURE = "Meta no contestó y no sabemos si alcanzó a salir. Revisa tu página de Facebook antes de reintentar.";
const LATE = "El CRM estuvo detenido a esa hora y no se publicó. Reinténtala para publicarla ahora.";

class NotConnected extends Error {}

export async function pageAccess(organizationId: string): Promise<{ token: string; connection: SocialConnection }> {
  const [connection, access] = await Promise.all([getSocialConnection(organizationId), getMetaAccess(organizationId)]);
  if (!connection || !access) throw new NotConnected();
  return { token: await readPageToken(access.token, connection.pageId), connection };
}

type Change = Partial<typeof p.$inferInsert>;

const save = (row: Row, change: Change) =>
  getDb().update(p).set({ ...change, updatedAt: new Date() }).where(and(eq(p.id, row.id), eq(p.organizationId, row.organizationId)));

const FIELDS = {
  facebook: { status: "facebookStatus", tryAt: "facebookTryAt", attempts: "facebookAttempts", error: "facebookError" },
  instagram: { status: "instagramStatus", tryAt: "instagramTryAt", attempts: "instagramAttempts", error: "instagramError" },
} as const;

async function fail(channel: SocialChannel, row: Row, message: string, extra: Change = {}): Promise<void> {
  const field = FIELDS[channel];
  await save(row, { ...extra, [field.status]: "failed", [field.tryAt]: null, [field.error]: message });
  await recordEvent({
    organizationId: row.organizationId, type: "post.failed", subject: { type: "social_post", id: row.id }, actorUserId: null,
    data: { channel: SOCIAL_CHANNELS[channel] }, dedupeKey: `post.failed:${row.id}:${channel}:${Date.now()}`,
  });
}

/** Tropiezo pasajero: se vuelve a intentar cada vez más espaciado y, si no cede, se avisa. */
async function later(channel: SocialChannel, row: Row, reason: unknown, status: "waiting" | "scheduled" = "waiting", extra: Change = {}): Promise<void> {
  const field = FIELDS[channel];
  const wait = RETRY_MS[row[field.attempts]];
  if (wait === undefined) return fail(channel, row, typeof reason === "string" ? reason : describeSocialError(reason), extra);
  await save(row, { ...extra, [field.status]: status, [field.attempts]: row[field.attempts] + 1, [field.tryAt]: new Date(Date.now() + wait) });
}

const fileUrl = (row: Row, file: string) => new URL(socialPhotoUrl(row.organizationId, file), getEnv().APP_BASE_URL).href;
const photoUrls = (row: Row) => row.photos.map((file) => fileUrl(row, file));

/** Facebook ya tiene el video: ¿terminó de prepararlo? */
async function confirmVideo(row: Row, token: string): Promise<void> {
  let found: Awaited<ReturnType<typeof readPageVideo>>;
  try {
    found = await readPageVideo(token, row.facebookPostId!);
  } catch (error) {
    if (isMissing(error)) return fail("facebook", row, "El video ya no está en Facebook. Si lo reintentas, sale uno nuevo.", { facebookPostId: null });
    return later("facebook", row, "No pudimos confirmar con Facebook si el video salió. Revisa tu página.", "scheduled");
  }
  const status = found?.status?.video_status;
  if (status === "error") return fail("facebook", row, "Facebook no pudo procesar el video. Prueba con otro archivo.", { facebookPostId: null });
  if (status !== "ready") return later("facebook", row, "Facebook no terminó de preparar el video. Toca «Reintentar» para confirmarlo.", "scheduled");
  // La dirección puede venir sin dominio.
  const url = found?.permalink_url ? new URL(found.permalink_url, "https://www.facebook.com").href : null;
  await save(row, { facebookStatus: "published", facebookTryAt: null, facebookError: null, facebookUrl: url?.startsWith("https://") ? url : null });
}

/** Meta ya la tiene: ¿salió a su hora? */
async function confirmFacebook(row: Row, token: string, now: Date): Promise<void> {
  const again = (minutes: number) => save(row, { facebookStatus: "scheduled", facebookTryAt: new Date(now.getTime() + minutes * MINUTE) });
  let found: Awaited<ReturnType<typeof readPagePost>>;
  try {
    found = await readPagePost(token, row.facebookPostId!);
  } catch (error) {
    if (isMissing(error)) return fail("facebook", row, "La publicación ya no está en Facebook. Si la reintentas, sale una nueva.", { facebookPostId: null });
    return later("facebook", row, "No pudimos confirmar con Facebook si salió. Revisa tu página.", "scheduled");
  }
  if (found?.is_published) {
    await save(row, { facebookStatus: "published", facebookTryAt: null, facebookError: null, facebookUrl: found.permalink_url?.startsWith("https://") ? found.permalink_url : null });
    return;
  }
  const due = row.scheduledAt?.getTime() ?? 0;
  if (due > now.getTime()) return void await again((due - now.getTime()) / MINUTE + 2);
  if (now.getTime() - due > LATE_MS) return fail("facebook", row, "Facebook todavía no la publica. Revísala en Meta Business Suite.");
  await again(5);
}

/** Meta ya tiene el video y lo está procesando: ¿ya salió? */
async function confirmMoment(row: Row, token: string): Promise<void> {
  let video: Awaited<ReturnType<typeof readPageMoment>>;
  try {
    video = await readPageMoment(token, row.facebookPostId!);
  } catch (error) {
    if (isMissing(error)) return fail("facebook", row, "El video ya no está en Facebook. Si lo reintentas, sale uno nuevo.", { facebookPostId: null });
    return later("facebook", row, "No pudimos confirmar con Facebook si salió. Revisa tu página.", "scheduled");
  }
  if (video.state === "published") return void await save(row, { facebookStatus: "published", facebookTryAt: null, facebookError: null, facebookUrl: video.url });
  if (video.state === "error") return fail("facebook", row, `Facebook no aceptó el video${video.reason ? `: ${video.reason.slice(0, 200)}` : "."}`, { facebookPostId: null });
  await later("facebook", row, "Facebook sigue procesando el video. Reinténtalo en unos minutos para confirmar.", "scheduled");
}

/** Reels e historias: Meta no los programa como una publicación, así que salen cuando llega su hora. */
async function sendFacebookMoment(row: Row, kind: "reel" | "story"): Promise<void> {
  let sent = false;
  try {
    const { token, connection: { pageId } } = await pageAccess(row.organizationId);
    if (row.facebookPostId) return await confirmMoment(row, token);
    const video = row.video ? fileUrl(row, row.video) : null;
    if (!video) {
      const [photoId] = await uploadPagePhotos(token, pageId, photoUrls(row).slice(0, 1), false);
      if (!photoId) return await fail("facebook", row, "La historia no tiene foto. Edítala y elige una.");
      sent = true;
      const postId = await publishPagePhotoStory(token, pageId, photoId);
      return void await save(row, { facebookStatus: "published", facebookPostId: postId, facebookError: null, facebookTryAt: null });
    }
    const videoId = await uploadPageMoment(token, pageId, kind, video);
    // Se anota antes de publicar: si la red se corta aquí, después se le pregunta a Meta en vez de repetir.
    await save(row, { facebookPostId: videoId });
    try {
      await publishPageMoment(token, pageId, kind, videoId, row.body);
    } catch (error) {
      if (!isAmbiguous(error)) {
        await save(row, { facebookPostId: null });
        throw error;
      }
    }
    await save(row, { facebookStatus: "scheduled", facebookAttempts: 0, facebookError: null, facebookTryAt: new Date(Date.now() + RETRY_MS[0]!) });
  } catch (error) {
    // Sin respuesta puede que sí haya salido: repetirla la duplicaría.
    if (sent && isAmbiguous(error)) return fail("facebook", row, UNSURE);
    return retryOrFail("facebook", row, error, row.facebookPostId ? "scheduled" : "waiting");
  }
}

async function sendFacebook(row: Row, now: Date): Promise<void> {
  // Quien la tenía se cayó a la mitad y no dejó número: no se repite a ciegas.
  if (row.facebookStatus === "sending" && !row.facebookPostId) return fail("facebook", row, UNSURE);
  const ahead = row.scheduledAt ? row.scheduledAt.getTime() - now.getTime() : 0;
  if (!row.facebookPostId) {
    if (ahead < -LATE_MS) return fail("facebook", row, LATE);
    // El video lo manda el CRM a su hora, porque Facebook tarda en prepararlo.
    if (ahead > 0 && (row.video || row.kind !== "post" || ahead < META_SCHEDULE_MS)) return void await save(row, { facebookStatus: "waiting", facebookTryAt: row.scheduledAt });
  }

  if (row.kind !== "post") return sendFacebookMoment(row, row.kind);

  let token: string;
  let pageId: string;
  let photoIds: string[];
  const at = ahead > 0 ? row.scheduledAt : null;
  try {
    const access = await pageAccess(row.organizationId);
    ({ token } = access);
    ({ pageId } = access.connection);
    if (row.facebookPostId) return await (row.video ? confirmVideo(row, token) : confirmFacebook(row, token, now));
    photoIds = await uploadPagePhotos(token, pageId, photoUrls(row), at !== null);
  } catch (error) {
    return retryOrFail("facebook", row, error, row.facebookPostId ? "scheduled" : "waiting");
  }

  let postId: string;
  const link = trackedLink(row.link, getEnv().APP_BASE_URL);
  try {
    postId = row.video ? await createPageVideo(token, pageId, { message: row.body, link, url: fileUrl(row, row.video) })
      : await createPagePost(token, pageId, { message: row.body, link, photoIds, at });
  } catch (error) {
    // Sin respuesta puede que sí haya salido: repetirla la duplicaría.
    if (isAmbiguous(error)) return fail("facebook", row, UNSURE);
    return retryOrFail("facebook", row, error);
  }
  if (row.video) return void await save(row, { facebookStatus: "scheduled", facebookPostId: postId, facebookAttempts: 0, facebookError: null, facebookTryAt: new Date(Date.now() + 10_000) });
  await save(row, at
    ? { facebookStatus: "scheduled", facebookPostId: postId, facebookAttempts: 0, facebookError: null, facebookTryAt: new Date(at.getTime() + 2 * MINUTE) }
    : { facebookStatus: "published", facebookPostId: postId, facebookError: null, facebookTryAt: null });
  if (!at) {
    const url = await readPermalink(token, postId, "permalink_url");
    if (url) await save(row, { facebookUrl: url });
  }
}

async function retryOrFail(channel: SocialChannel, row: Row, error: unknown, status: "waiting" | "scheduled" = "waiting"): Promise<void> {
  if (error instanceof NotConnected) return fail(channel, row, "La página ya no está conectada. Conéctala y reintenta.");
  if (isTransient(error)) return later(channel, row, error, status);
  return fail(channel, row, describeSocialError(error));
}

async function sendInstagram(row: Row, now: Date): Promise<void> {
  if (row.scheduledAt && !row.instagramContainerId && now.getTime() - row.scheduledAt.getTime() > LATE_MS) return fail("instagram", row, LATE);
  const published = async (token: string, postId: string | null) => {
    await save(row, { instagramStatus: "published", instagramPostId: postId, instagramTryAt: null, instagramError: null });
    const url = postId ? await readPermalink(token, postId, "permalink") : null;
    if (url) await save(row, { instagramUrl: url });
  };
  try {
    const { token, connection } = await pageAccess(row.organizationId);
    if (!connection.instagramId) return await fail("instagram", row, "La página conectada no tiene una cuenta de Instagram ligada.");
    let container = row.instagramContainerId;
    if (container) {
      // Un intento anterior la preparó: Instagram dice si alcanzó a salir.
      const { status_code } = await readInstagramContainer(token, container);
      if (status_code === "PUBLISHED") return await published(token, null);
      if (status_code === "EXPIRED" || status_code === "ERROR") container = null;
    }
    if (!container) {
      container = await createInstagramContainer(token, connection.instagramId, row.instagramBody || row.body, photoUrls(row), row.video ? fileUrl(row, row.video) : null, row.kind === "story");
      await save(row, { instagramContainerId: container });
    }
    const { status_code, status } = await readInstagramContainer(token, container);
    if (status_code === "ERROR" || status_code === "EXPIRED") {
      return await fail("instagram", row, `Instagram no pudo preparar ${row.video ? "el video" : "las fotos"}${status ? `: ${status.slice(0, 200)}` : "."}`, { instagramContainerId: null });
    }
    if (status_code !== "FINISHED") return await later("instagram", row, `Instagram no terminó de preparar ${row.video ? "el video" : "las fotos"}. Inténtalo de nuevo.`);
    // Si aquí se corta la red, la siguiente vuelta le pregunta a Instagram antes de repetir.
    await published(token, await publishInstagram(token, connection.instagramId, container));
  } catch (error) {
    await retryOrFail("instagram", row, error);
  }
}

const ACTIVE = { facebook: ["waiting", "sending", "scheduled"], instagram: ["waiting", "sending"] } as const;

/** Toma una sola publicación que ya toca. Dos procesos nunca toman la misma. */
async function claim(channel: SocialChannel, now: Date, only?: SQL): Promise<Row | null> {
  const field = FIELDS[channel];
  return getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(p)
      .where(and(lte(p[field.tryAt], now), inArray(p[field.status], [...ACTIVE[channel]]), only))
      .orderBy(asc(p[field.tryAt])).limit(1).for("update", { skipLocked: true });
    if (!row) return null;
    await tx.update(p).set({ [field.status]: "sending", [field.tryAt]: new Date(now.getTime() + CLAIM_MS) }).where(eq(p.id, row.id));
    return row;
  });
}

const BATCH = 50;

/** Manda todo lo que ya toca, de una en una. */
export async function runDueSocialPosts(): Promise<number> {
  let sent = 0;
  for (const [channel, send] of [["facebook", sendFacebook], ["instagram", sendInstagram]] as const) {
    for (let i = 0; i < BATCH; i += 1) {
      const now = new Date();
      const row = await claim(channel, now);
      if (!row) break;
      await send(row, now).catch((error) => console.error(`[publicaciones] ${channel} ${row.id}:`, error instanceof Error ? error.message : error));
      sent += 1;
    }
  }
  return sent;
}
