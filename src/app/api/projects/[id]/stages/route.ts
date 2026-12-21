import { apiError, withAuth } from "@/lib/api";
import { getProject } from "@/server/projects/service";
import { canManageTeam } from "@/lib/auth/team-roles";

export const GET = withAuth(async (session, _req, { params }) => {
  const { id } = await params;
  const project = await getProject(session.organizationId, id, canManageTeam(session.role) ? undefined : session.userId);
  if (!project) return apiError(404, "not_found", "Proyecto no encontrado");
  return Response.json({ stages: project.stages });
});
