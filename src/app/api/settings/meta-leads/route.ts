import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { getMetaLeadActivity } from "@/server/meta-leads/activity";
import { listDatasets, listForms, listPages, readPageToken } from "@/server/meta-leads/graph";
import { deleteMetaLeadsConfig, getMetaAccess, getMetaLeadsConfig, saveMetaLeadsConfig } from "@/server/meta-leads/settings";
import { describeMetaError, getMetaLeadsStatus, resetMetaLeadsStatus, syncMetaLeads } from "@/server/meta-leads/sync";

export const dynamic = "force-dynamic";

const NO_ACCESS = "Primero guarda el token y la cuenta en la tarjeta de Meta Ads.";

async function view(organizationId: string) {
  const [access, config, activity] = await Promise.all([
    getMetaAccess(organizationId),
    getMetaLeadsConfig(organizationId),
    getMetaLeadActivity(organizationId),
  ]);
  return { ready: Boolean(access), config, status: getMetaLeadsStatus(organizationId), activity };
}

/** `?options=1` consulta a Meta las páginas y conjuntos de datos para elegir. */
export const GET = withOwner(async (session, req: Request) => {
  if (new URL(req.url).searchParams.get("options") !== "1") return Response.json(await view(session.organizationId));
  const access = await getMetaAccess(session.organizationId);
  if (!access) return apiError(409, "not_ready", NO_ACCESS);
  try {
    const pages = await listPages(access.token);
    // Sin permiso sobre los datos todavía se pueden recibir prospectos.
    const datasets = await listDatasets(access.token, access.adAccountId).catch(() => []);
    return Response.json({ pages, datasets });
  } catch (error) {
    return apiError(502, "meta_error", describeMetaError(error, "opciones"));
  }
});

const bodySchema = z.object({
  pageId: z.string().regex(/^\d{1,64}$/, "Elige una página"),
  pageName: z.string().trim().max(255),
  /** Días hacia atrás la primera vez; Meta guarda los envíos 90 días. */
  importDays: z.union([z.literal(0), z.literal(7), z.literal(90)]),
  datasetId: z.string().regex(/^\d{1,64}$/).nullable(),
  datasetName: z.string().trim().max(255).nullable(),
});

export const PUT = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const access = await getMetaAccess(session.organizationId);
  if (!access) return apiError(409, "not_ready", NO_ACCESS);
  const { importDays, ...choice } = body.data;
  try {
    // Se comprueba antes de guardar: la pantalla no debe decir «conectado» sin serlo.
    await listForms(await readPageToken(access.token, choice.pageId), choice.pageId);
  } catch (error) {
    return apiError(502, "meta_error", describeMetaError(error, "leer"));
  }
  const previous = await getMetaLeadsConfig(session.organizationId);
  await saveMetaLeadsConfig(session.organizationId, {
    ...choice,
    since: previous?.pageId === choice.pageId ? previous.since : new Date(Date.now() - importDays * 86_400_000).toISOString(),
  });
  resetMetaLeadsStatus(session.organizationId);
  await syncMetaLeads(session.organizationId);
  return Response.json(await view(session.organizationId));
});

/** Revisar ahora, sin esperar la siguiente vuelta. */
export const POST = withOwner(async (session) => {
  resetMetaLeadsStatus(session.organizationId);
  await syncMetaLeads(session.organizationId);
  return Response.json(await view(session.organizationId));
});

/** Deja de recibir y de reportar. Los prospectos que ya entraron se quedan. */
export const DELETE = withOwner(async (session) => {
  await deleteMetaLeadsConfig(session.organizationId);
  resetMetaLeadsStatus(session.organizationId);
  return Response.json(await view(session.organizationId));
});
