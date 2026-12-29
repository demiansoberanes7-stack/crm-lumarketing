import { graphRequest, MetaApiError } from "@/lib/meta/client";
import type { SocialConnection } from "@/lib/social-posts";

/** Publicar en la página de Facebook y en su cuenta de Instagram, por la Graph API. */

type RawPage = { id: string; name?: string; instagram_business_account?: { id: string; username?: string } };

/** Páginas del token con la cuenta profesional de Instagram ligada a cada una. */
export async function listSocialPages(token: string): Promise<SocialConnection[]> {
  const read = (fields: string) =>
    graphRequest<{ data?: RawPage[] }>(`me/accounts?${new URLSearchParams({ limit: "100", fields })}`, { token });
  const body = await read("id,name,instagram_business_account{id,username}").catch((error: unknown) => {
    // Sin permiso sobre Instagram todavía se puede publicar en la página.
    if (error instanceof MetaApiError && [10, 100, 200].includes(error.code ?? 0)) return read("id,name");
    throw error;
  });
  return (body?.data ?? []).map((page) => ({
    pageId: page.id,
    pageName: page.name ?? page.id,
    instagramId: page.instagram_business_account?.id ?? null,
    instagramName: page.instagram_business_account?.username ?? null,
  }));
}

const post = async (path: string, token: string, body: unknown): Promise<string> => {
  const { id } = (await graphRequest<{ id?: string }>(path, { method: "POST", token, body })) ?? {};
  if (!id) throw new MetaApiError("Meta no devolvió el identificador", { status: 502 });
  return id;
};

/** Sube fotos sin publicarlas. Repetirlo no deja nada a la vista. */
export async function uploadPagePhotos(token: string, pageId: string, urls: string[], scheduled: boolean): Promise<string[]> {
  const ids: string[] = [];
  for (const url of urls) ids.push(await post(`${pageId}/photos`, token, { url, published: false, ...(scheduled ? { temporary: true } : {}) }));
  return ids;
}

export function createPagePost(token: string, pageId: string, input: { message: string; link: string | null; photoIds: string[]; at: Date | null }): Promise<string> {
  const { message, link, photoIds, at } = input;
  // Con fotos, Facebook no enseña además la vista previa del enlace: va en el texto.
  const text = photoIds.length > 0 && link && !message.includes(link) ? [message, link].filter(Boolean).join("\n\n") : message;
  return post(`${pageId}/feed`, token, {
    ...(text ? { message: text } : {}),
    ...(photoIds.length > 0 ? { attached_media: photoIds.map((id) => ({ media_fbid: id })) } : link ? { link } : {}),
    ...(at ? { published: false, scheduled_publish_time: Math.floor(at.getTime() / 1000), unpublished_content_type: "SCHEDULED" } : {}),
  });
}

/** Facebook descarga el video de su dirección y lo procesa después de contestar. */
export const createPageVideo = (token: string, pageId: string, input: { message: string; link: string | null; url: string }): Promise<string> =>
  post(`${pageId}/videos`, token, { file_url: input.url, description: input.link && !input.message.includes(input.link) ? [input.message, input.link].filter(Boolean).join("\n\n") : input.message });

export const readPageVideo = (token: string, videoId: string) =>
  graphRequest<{ status?: { video_status?: string }; permalink_url?: string }>(`${videoId}?fields=status,permalink_url`, { token });

export const readPagePost = (token: string, postId: string) =>
  graphRequest<{ is_published?: boolean; permalink_url?: string }>(`${postId}?fields=is_published,permalink_url`, { token });

/** ¿Meta contestó que eso no existe? */
export const isMissing = (error: unknown): boolean =>
  error instanceof MetaApiError && !error.isAuthError && (error.status === 404 || error.code === 100);

/** Quita una publicación programada. Si ya no estaba, también sirve. */
export async function deletePagePost(token: string, postId: string): Promise<void> {
  try {
    await graphRequest(postId, { method: "DELETE", token });
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

/** Prepara la publicación de Instagram. Nadie la ve hasta `publishInstagram`. */
export async function createInstagramContainer(token: string, instagramId: string, caption: string, urls: string[], video: string | null = null): Promise<string> {
  const path = `${instagramId}/media`;
  if (video) return post(path, token, { media_type: "REELS", video_url: video, caption, share_to_feed: true });
  if (urls.length === 1) return post(path, token, { image_url: urls[0], caption });
  const children: string[] = [];
  for (const url of urls) children.push(await post(path, token, { image_url: url, is_carousel_item: true }));
  return post(path, token, { media_type: "CAROUSEL", children: children.join(","), caption });
}

export const readInstagramContainer = (token: string, containerId: string) =>
  graphRequest<{ status_code?: "IN_PROGRESS" | "FINISHED" | "PUBLISHED" | "ERROR" | "EXPIRED"; status?: string }>(`${containerId}?fields=status_code,status`, { token });

export const publishInstagram = (token: string, instagramId: string, containerId: string) =>
  post(`${instagramId}/media_publish`, token, { creation_id: containerId });

export async function readPermalink(token: string, id: string, field: "permalink" | "permalink_url"): Promise<string | null> {
  const body = await graphRequest<Record<string, string | undefined>>(`${id}?fields=${field}`, { token }).catch(() => null);
  const url = body?.[field];
  return url && /^https:\/\//.test(url) ? url : null;
}

/** Meta pide esperar o tuvo un tropiezo: no es culpa del contenido. */
export const isTransient = (error: unknown): boolean =>
  error instanceof MetaApiError && !error.isAuthError && (error.status === 0 || error.status >= 500 || [1, 2, 4, 17, 32, 341, 613, 9007].includes(error.code ?? 0));

/** No se sabe si Meta alcanzó a publicar. */
export const isAmbiguous = (error: unknown): boolean =>
  error instanceof MetaApiError && (error.status === 0 || error.status >= 500);

export function describeSocialError(error: unknown): string {
  if (!(error instanceof MetaApiError)) return "Algo falló dentro del CRM. Inténtalo de nuevo.";
  if (error.isAuthError) return "La clave de Meta venció o fue revocada. El propietario debe pegar una nueva en Ajustes, Marketing, tarjeta de Meta Ads.";
  if (isTransient(error)) return "Meta no respondió o pidió esperar. Inténtalo de nuevo en unos minutos.";
  if (error.code === 368) return "Meta bloqueó por un tiempo las publicaciones de esta cuenta. Revisa los avisos dentro de Facebook.";
  if (error.code === 9) return "Instagram ya no acepta más publicaciones hoy. Inténtalo mañana.";
  if ([3, 10, 200].includes(error.code ?? 0) || error.status === 403) {
    return "Meta no dio permiso. La clave necesita pages_show_list, pages_read_engagement y pages_manage_posts; para Instagram, también instagram_basic e instagram_content_publish.";
  }
  return `Meta no aceptó la publicación: ${error.message.slice(0, 200)}`;
}
