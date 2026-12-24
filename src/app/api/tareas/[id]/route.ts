import { withOwnRecord } from "@/server/auth/advisor-scope";
import { parseBody } from "@/lib/api";
import { updateTaskSchema } from "@/lib/project-contract";
import { deleteTask, updateTask } from "@/server/projects/tasks";
import { partyError } from "@/server/party";
import { projectErrorResponse } from "@/server/projects/errors";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

export const PATCH = withOwnRecord("task", "Tarea no encontrada", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, updateTaskSchema);
  if (!body.ok) return body.response;
  const invalid = await partyError(session, body.data);
  if (invalid) return invalid;
  try {
    const task = await updateTask(session.organizationId, null, id, body.data);
    return Response.json({ ok: true, task });
  } catch (error) {
    return projectErrorResponse(error);
  }
});

export const DELETE = withOwnRecord("task", "Tarea no encontrada", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  try {
    await deleteTask(session.organizationId, null, id);
    return Response.json({ ok: true });
  } catch (error) {
    return projectErrorResponse(error);
  }
});
