import { withOwnRecord } from "@/server/auth/advisor-scope";
import { parseBody } from "@/lib/api";
import { updateTaskSchema } from "@/lib/project-contract";
import { updateTask, deleteTask } from "@/server/projects/tasks";
import { partyError } from "@/server/party";
import { projectErrorResponse } from "@/server/projects/errors";

export const PATCH = withOwnRecord("project", "Proyecto no encontrado", async (session, req: Request, { params }: { params: Promise<{ id: string; taskId: string }> }) => {
  const { id, taskId } = await params;
  const body = await parseBody(req, updateTaskSchema);
  if (!body.ok) return body.response;
  const invalid = await partyError(session, body.data);
  if (invalid) return invalid;
  try {
    return Response.json({ task: await updateTask(session.organizationId, id, taskId, body.data) });
  } catch (error) { return projectErrorResponse(error); }
});

export const DELETE = withOwnRecord("project", "Proyecto no encontrado", async (session, _req, { params }: { params: Promise<{ id: string; taskId: string }> }) => {
  const { id, taskId } = await params;
  try {
    await deleteTask(session.organizationId, id, taskId);
    return Response.json({ ok: true });
  } catch (error) { return projectErrorResponse(error); }
});
