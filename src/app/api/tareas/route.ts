import { apiError, parseBody, withAuth } from "@/lib/api";
import { createTaskSchema, taskStateSchema } from "@/lib/project-contract";
import { createStandaloneTask, listAllTasks } from "@/server/projects/tasks";
import { projectErrorResponse } from "@/server/projects/errors";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";
export const GET = withAuth(async (session, req: Request) => {
  const query = new URL(req.url).searchParams;
  const estado = query.get("estado") || undefined;
  const includeArchived = query.get("archived") === "true";
  if (estado && !taskStateSchema.safeParse(estado).success) return apiError(422, "invalid_state", "Estado de tarea no válido");
  return Response.json({ tasks: await listAllTasks(session.organizationId, {
    estado,
    projectId: query.get("projectId") || undefined,
    assigneeId: canManageTeam(session.role) ? query.get("assigneeId") || undefined : session.userId,
    includeArchived,
  }) });
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, createTaskSchema);
  if (!body.ok) return body.response;
  try {
    const taskId = await createStandaloneTask(session.organizationId, {
      ...body.data,
      description: body.data.description ?? undefined,
      assigneeId: body.data.assigneeId ?? undefined,
      prioridad: body.data.prioridad ?? undefined,
      dueDate: body.data.dueDate ?? undefined,
      startAt: body.data.startAt ?? undefined,
      endAt: body.data.endAt ?? undefined,
    });
    return Response.json({ ok: true, taskId }, { status: 201 });
  } catch (error) {
    return projectErrorResponse(error);
  }
});
