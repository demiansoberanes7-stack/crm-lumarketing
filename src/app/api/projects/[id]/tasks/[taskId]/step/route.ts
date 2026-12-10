import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { moveTaskToStep } from "@/server/projects/service";
import { projectErrorResponse } from "@/server/projects/errors";

export const dynamic = "force-dynamic";

const schema = z.object({
  stepKey: z.string().trim().min(1).max(100).nullable(),
});

/** PATCH — mover una tarea entre etapas del expediente (Kanban). */
export const PATCH = withAuth(async (session, req: Request, { params }) => {
  const { id, taskId } = await params;
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  try {
    return Response.json(await moveTaskToStep(session.organizationId, id, taskId, body.data.stepKey));
  } catch (error) {
    return projectErrorResponse(error);
  }
});
