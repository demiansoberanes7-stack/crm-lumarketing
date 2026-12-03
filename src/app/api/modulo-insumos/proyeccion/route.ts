import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { projectModuloInstructive } from "@/server/modulo-insumos/service";
import { moduloInsumosErrorResponse } from "@/server/modulo-insumos/http";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";

export const dynamic = "force-dynamic";

const projectionSchema = z.object({
  instructionId: z.string().min(1).max(255),
  pieces: z.number().int().min(0).max(1_000_000).nullable(),
});

export const POST = withAuth(async (session, request: Request) => {
  await ensureModuloInsumosSchema();
  const body = await parseBody(request, projectionSchema);
  if (!body.ok) return body.response;
  try {
    const projection = await projectModuloInstructive(session.organizationId, body.data.instructionId, body.data.pieces);
    return Response.json({ projection });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});
