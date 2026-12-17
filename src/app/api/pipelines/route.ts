import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { authorizeManagerRole } from "@/lib/auth/resource-access";
import { archiveUserPipeline, createUserPipeline, listVisiblePipelines } from "@/modules/leads/public";

export const dynamic = "force-dynamic";

/** Catálogo de pipelines visibles para la sesión (admin ve todos; advisor, los suyos + los del sistema). */
export const GET = withAuth(async (session) => {
  const pipelines = await listVisiblePipelines(
    session.organizationId,
    session.userId,
    session.role
  );
  return Response.json({ pipelines });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  stages: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        kind: z.enum(["open", "qualified", "won", "lost"]),
      })
    )
    .max(20)
    .optional(),
});

/** Solo administradores crean pipelines; sin `stages` nace con las etapas sugeridas. */
export const POST = withAuth(async (session, req: Request) => {
  const createAccess = authorizeManagerRole(session.role, "Solo los administradores pueden crear pipelines");
  if (!createAccess.allowed) {
    return apiError(403, "forbidden", createAccess.message);
  }
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const pipeline = await createUserPipeline({
    organizationId: session.organizationId,
    userId: session.userId,
    name: body.data.name,
    stages: body.data.stages,
  });
  return Response.json({ pipeline }, { status: 201 });
});

/** Archiva un pipeline personal; los pipelines del sistema nunca se eliminan. */
export const DELETE = withAuth(async (session, req: Request) => {
  const deleteAccess = authorizeManagerRole(session.role, "Solo los administradores pueden eliminar pipelines");
  if (!deleteAccess.allowed) {
    return apiError(403, "forbidden", deleteAccess.message);
  }

  const key = new URL(req.url).searchParams.get("pipeline")?.trim();
  if (!key) return apiError(422, "invalid_body", "Falta el pipeline");

  const pipeline = await archiveUserPipeline({
    organizationId: session.organizationId,
    key,
  });
  if (!pipeline) return apiError(404, "pipeline_not_found", "Pipeline personal no encontrado");

  return Response.json({ pipeline });
});
