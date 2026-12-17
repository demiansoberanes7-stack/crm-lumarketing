import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { publishAutomationFlow } from "@/server/automation-flows/service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ flowId: z.string().trim().min(1).max(80) }).strict();

/** Publica una revisión validada; la revisión publicada queda inmutable. */
export const POST = withPermission("settings:write", async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    const flow = await publishAutomationFlow(session.organizationId, body.data.flowId, session.userId);
    if (!flow) return apiError(404, "workflow_not_found", "No existe un borrador de ese flujo.");
    return Response.json({ flow, published: true });
  } catch (error) {
    return apiError(422, "invalid_workflow", error instanceof Error ? error.message : "El grafo no se puede publicar.");
  }
});
