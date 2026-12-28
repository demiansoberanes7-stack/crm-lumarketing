import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { featureOn } from "@/server/features";
import { readPageToken } from "@/server/meta-leads/graph";
import { getMetaAccess } from "@/server/meta-leads/settings";
import { describeSocialError, listSocialPages } from "@/server/social/graph";
import { pendingSocialPosts } from "@/server/social/service";
import { deleteSocialConnection, getSocialConnection, saveSocialConnection } from "@/server/social/settings";

export const dynamic = "force-dynamic";

const NO_ACCESS = "Primero guarda la clave de Meta en Ajustes, Marketing, tarjeta de Meta Ads.";

const owner = <Args extends unknown[]>(handler: (session: SessionContext, ...args: Args) => Promise<Response>) => {
  const route = withOwner<Args>(handler);
  return async (...args: Args): Promise<Response> => featureOn("ads") ? route(...args) : new Response(null, { status: 404 });
};

/** Páginas que el token administra, para elegir una. */
export const GET = owner(async (session, _req: Request) => {
  const access = await getMetaAccess(session.organizationId);
  if (!access) return apiError(409, "not_ready", NO_ACCESS);
  try {
    return Response.json({ pages: await listSocialPages(access.token) });
  } catch (error) {
    return apiError(502, "meta_error", describeSocialError(error));
  }
});

const bodySchema = z.object({ pageId: z.string().regex(/^\d{1,64}$/, "Elige una página"), instagram: z.boolean() });

export const PUT = owner(async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const { organizationId } = session;
  const access = await getMetaAccess(organizationId);
  if (!access) return apiError(409, "not_ready", NO_ACCESS);
  const current = await getSocialConnection(organizationId);
  if (current && current.pageId !== body.data.pageId && await pendingSocialPosts(organizationId) > 0) {
    return apiError(409, "pending", "Hay publicaciones programadas en la página actual. Cancélalas antes de cambiarla.");
  }
  try {
    // Los nombres y la cuenta de Instagram los dice Meta, no la pantalla.
    const page = (await listSocialPages(access.token)).find((item) => item.pageId === body.data.pageId);
    if (!page) return apiError(422, "invalid_page", "La clave de Meta no administra esa página.");
    await readPageToken(access.token, page.pageId);
    await saveSocialConnection(organizationId, body.data.instagram ? page : { ...page, instagramId: null, instagramName: null });
    return Response.json({ ok: true });
  } catch (error) {
    return apiError(502, "meta_error", describeSocialError(error));
  }
});

/** Deja de publicar. Lo que ya salió se queda en Facebook e Instagram. */
export const DELETE = owner(async (session, _req: Request) => {
  if (await pendingSocialPosts(session.organizationId) > 0) {
    return apiError(409, "pending", "Hay publicaciones programadas. Cancélalas antes de desconectar la página.");
  }
  await deleteSocialConnection(session.organizationId);
  return Response.json({ ok: true });
});
