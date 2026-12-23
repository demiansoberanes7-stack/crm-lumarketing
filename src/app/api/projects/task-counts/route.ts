import { advisorId } from "@/server/auth/advisor-scope";
import { withAuth } from "@/lib/api";
import { getProjectTaskCounts } from "@/server/projects/tasks";

export const dynamic = "force-dynamic";

/** GET — agregados de tareas no archivadas por proyecto. */
export const GET = withAuth(async (session) => {
  return Response.json(await getProjectTaskCounts(session.organizationId, advisorId(session)));
});
