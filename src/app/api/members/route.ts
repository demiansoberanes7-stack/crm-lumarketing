import { withAuth } from "@/lib/api";
import { listProjectMembers } from "@/server/projects/members";

export const dynamic = "force-dynamic";
// Listado operativo para asignaciones; la administración de roles se protege
// en /api/settings/roles y /api/members/[userId]/role.
export const GET = withAuth(async (session) => Response.json({ members: await listProjectMembers(session.organizationId) }));
