import { apiError, parseBody, withAuth } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { getProfile, profileSchema, saveProfile } from "@/server/advisor-portal/profile";
import { listProjectMembers } from "@/server/projects/members";

export const dynamic = "force-dynamic";

/** Quien opera la instancia y está de visita no es parte de este equipo: no tiene perfil aquí. */
async function me(session: SessionContext) {
  const member = session.visiting ? null : (await listProjectMembers(session.organizationId)).find((item) => item.userId === session.userId);
  return member ? { id: member.userId, name: member.name } : null;
}
const outsider = () => apiError(403, "visiting", "Estás de visita en este negocio.");

/** El perfil de quien abrió la sesión. No recibe a quién editar: así nadie cambia el de otra persona. */
export const GET = withAuth(async (session) => {
  const user = await me(session);
  return user ? Response.json(await getProfile(session.organizationId, user)) : outsider();
});

export const PUT = withAuth(async (session, req: Request) => {
  const user = await me(session);
  if (!user) return outsider();
  const body = await parseBody(req, profileSchema);
  if (!body.ok) return body.response;
  await saveProfile(session.organizationId, user, body.data);
  return Response.json(await getProfile(session.organizationId, user));
});
