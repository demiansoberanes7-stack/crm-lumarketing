import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { createPersonalToken, disconnectAssistant, listAssistantAccess, revokePersonalToken } from "@/server/mcp/connections";
import { CRM_SCOPES, mcpEnabled } from "@/server/mcp/oauth";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/** Cada persona administra lo suyo. De visita en otro negocio no se crean accesos a sus datos. */
function refuse(session: SessionContext): Response | null {
  if (!mcpEnabled()) return apiError(404, "not_found", "Módulo no disponible.");
  return session.visiting ? apiError(403, "visiting", "Estás de visita en este negocio.") : null;
}

export const GET = withAuth(async (session) =>
  refuse(session) ?? Response.json(await listAssistantAccess(session), { headers: NO_STORE })
);

const createSchema = z.object({
  name: z.string().trim().min(2, "Ponle un nombre para reconocerlo.").max(80),
  scopes: z.array(z.enum(CRM_SCOPES)).min(1, "Elige al menos un permiso."),
  expiresInDays: z.union([z.literal(30), z.literal(90), z.literal(365)]).nullable(),
}).strict();

export const POST = withAuth(async (session, req: Request) => {
  const refused = refuse(session);
  if (refused) return refused;
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const created = await createPersonalToken(session, { ...body.data, scopes: [...new Set(body.data.scopes)] });
  if ("error" in created) return apiError(422, "token_refused", created.error);
  return Response.json(created, { status: 201, headers: NO_STORE });
});

const removeSchema = z.union([
  z.object({ tokenId: z.string().min(1).max(255) }).strict(),
  z.object({ clientId: z.string().min(1).max(2048) }).strict(),
]);

export const DELETE = withAuth(async (session, req: Request) => {
  const refused = refuse(session);
  if (refused) return refused;
  const body = await parseBody(req, removeSchema);
  if (!body.ok) return body.response;
  const done = "tokenId" in body.data
    ? await revokePersonalToken(session, body.data.tokenId)
    : await disconnectAssistant(session, body.data.clientId);
  return done ? Response.json({ ok: true }) : apiError(404, "not_found", "Ese acceso ya no existe.");
});
