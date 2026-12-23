import { withOwnRecord } from "@/server/auth/advisor-scope";
import { createProjectStep, createProjectStepSchema, listProjectSteps } from "@/server/projects/steps";
import { projectErrorResponse } from "@/server/projects/errors";
import { parseBody } from "@/lib/api";

export const dynamic = "force-dynamic";

/** GET — pasos del expediente (siembra el stepper del tipo si falta) */
export const GET = withOwnRecord("project", "Proyecto no encontrado", async (session, _req, { params }) => {
  const { id } = await params;
  try {
    const result = await listProjectSteps(session.organizationId, id);
    return Response.json(result);
  } catch (error) {
    return projectErrorResponse(error);
  }
});

/** POST — agregar una etapa vacía al proyecto actual. */
export const POST = withOwnRecord("project", "Proyecto no encontrado", async (session, req, { params }) => {
  const { id } = await params;
  const body = await parseBody(req as Request, createProjectStepSchema);
  if (!body.ok) return body.response;
  try {
    return Response.json({ stepKey: await createProjectStep(session.organizationId, id, body.data) }, { status: 201 });
  } catch (error) {
    return projectErrorResponse(error);
  }
});
