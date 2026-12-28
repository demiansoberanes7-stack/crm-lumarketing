import { withOwnRecord } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { parseBody } from "@/lib/api";
import { saveProjectStep, setStepStatus } from "@/server/projects/steps";
import { projectErrorResponse } from "@/server/projects/errors";

export const dynamic = "force-dynamic";

const putSchema = z.object({
  data: z.record(z.string(), z.unknown()).optional(),
  complete: z.boolean().optional(),
});

/** PUT — guardar borrador (`complete:false`) o completar un paso */
export const PUT = withOwnRecord("project", "Proyecto no encontrado", async (session, req: Request, { params }: { params: Promise<{ id: string; stepKey: string }> }) => {
  const { id, stepKey } = await params;
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;

  try {
    const result = await saveProjectStep(
      session.organizationId,
      id,
      stepKey,
      body.data.data ?? {},
      body.data.complete === true,
      session.userId
    );
    return Response.json(result);
  } catch (error) {
    return projectErrorResponse(error);
  }
});

const patchSchema = z.object({ status: z.enum(["pendiente", "en_proceso", "completado"]) }).strict();

/** PATCH — activar, terminar o reabrir una etapa sin capturar datos */
export const PATCH = withOwnRecord("project", "Proyecto no encontrado", async (session, req: Request, { params }: { params: Promise<{ id: string; stepKey: string }> }) => {
  const { id, stepKey } = await params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  try {
    return Response.json(await setStepStatus(session.organizationId, id, stepKey, body.data.status, session.userId));
  } catch (error) {
    return projectErrorResponse(error);
  }
});
