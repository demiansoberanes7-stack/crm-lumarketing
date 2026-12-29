import { withOwner } from "@/lib/api";
import { createGoogleLeadsKey, googleLeadsView, removeGoogleLeads } from "@/server/google-leads/service";

export const dynamic = "force-dynamic";

const view = async (organizationId: string) => ({ ...(await googleLeadsView(organizationId)), path: `/api/webhooks/google-leads/${organizationId}` });

export const GET = withOwner(async (session) => Response.json(await view(session.organizationId)));

/** Crea o cambia la clave. Es la única respuesta que la trae completa. */
export const POST = withOwner(async (session) => {
  const key = await createGoogleLeadsKey(session.organizationId);
  return Response.json({ ...(await view(session.organizationId)), key }, { headers: { "cache-control": "no-store" } });
});

/** Deja de recibir. Los prospectos que ya entraron se quedan. */
export const DELETE = withOwner(async (session) => {
  await removeGoogleLeads(session.organizationId);
  return Response.json(await view(session.organizationId));
});
