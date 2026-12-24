import { advisorId } from "@/server/auth/advisor-scope";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { createTaskSchema, taskStateSchema } from "@/lib/project-contract";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { createStandaloneTask, listAllTasks } from "@/server/projects/tasks";
import { partyError } from "@/server/party";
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
  const invalid = await partyError(session, body.data);
  if (invalid) return invalid;
  const tooLong = textOverLimit([
    { label: "El título", value: body.data.title, max: PDF_TEXT_LIMITS.taskTitle },
    { label: "La descripción", value: body.data.description, max: PDF_TEXT_LIMITS.taskDescription },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);
  try {
    const taskId = await createStandaloneTask(session.organizationId, {
      ...body.data,
      description: body.data.description ?? undefined,
      // Un asesor solo ve sus tareas: sin responsable, la suya desaparecía al guardarla.
      assigneeId: body.data.assigneeId ?? advisorId(session) ?? undefined,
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
