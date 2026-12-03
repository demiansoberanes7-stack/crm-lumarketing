import { withAuth } from "@/lib/api";
import { duplicateModuloInstruction } from "@/server/modulo-insumos/service";
import { moduloInsumosErrorResponse } from "@/server/modulo-insumos/http";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

export const POST = withAuth(async (session, _request: Request, { params }: Params) => {
  await ensureModuloInsumosSchema();
  const { id } = await params;
  try {
    const instructivo = await duplicateModuloInstruction(session.organizationId, id);
    return Response.json({ ok: true, instructivo }, { status: 201 });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});
