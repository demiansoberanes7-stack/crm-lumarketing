import { apiError, parseBody } from "@/lib/api";
import { controlActionSchema } from "@/lib/project-control";
import { withOwnRecord } from "@/server/auth/advisor-scope";
import { featureOn } from "@/server/features";
import { getControl, runControl } from "@/server/projects/control";
import { ProjectError, projectErrorResponse } from "@/server/projects/errors";
import { getProject } from "@/server/projects/service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = withOwnRecord("project", "Proyecto no encontrado", async (session, _req: Request, { params }: Ctx) => {
  if (!featureOn("proyectos")) return new Response(null, { status: 404 });
  const { id } = await params;
  if (!await getProject(session.organizationId, id)) return apiError(404, "not_found", "Proyecto no encontrado");
  return Response.json(await getControl(session, id));
});

export const POST = withOwnRecord("project", "Proyecto no encontrado", async (session, req: Request, { params }: Ctx) => {
  if (!featureOn("proyectos")) return new Response(null, { status: 404 });
  const body = await parseBody(req, controlActionSchema);
  if (!body.ok) return body.response;
  const { id } = await params;
  try {
    // `canAccess` deja pasar a administración sin mirar el negocio: aquí se comprueba.
    const project = await getProject(session.organizationId, id);
    if (!project) throw new ProjectError(404, "Proyecto no encontrado");
    await runControl(session, id, body.data);
    return Response.json({ id, name: project.name, control: await getControl(session, id) });
  } catch (error) { return projectErrorResponse(error); }
});
