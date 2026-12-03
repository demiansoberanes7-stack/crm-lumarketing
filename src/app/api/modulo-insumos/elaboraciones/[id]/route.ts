import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { archiveModuloProduction } from "@/server/modulo-insumos/service";
import { moduloInsumosErrorResponse } from "@/server/modulo-insumos/http";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

const archiveSchema = z.object({ archived: z.boolean() }).strict();

export const PATCH = withAuth(async (session, request: Request, { params }: Params) => {
  await ensureModuloInsumosSchema();
  const { id } = await params;
  const body = await parseBody(request, archiveSchema);
  if (!body.ok) return body.response;
  try {
    await archiveModuloProduction(session.organizationId, id, body.data.archived);
    return Response.json({ ok: true, id, archived: body.data.archived });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});
