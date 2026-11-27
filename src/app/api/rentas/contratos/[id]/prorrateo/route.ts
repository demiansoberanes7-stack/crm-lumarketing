import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { changeContractRentWithProration } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const POST = withAuth(async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (normalizarRol(session.role) !== "administrador") {
    return apiError(403, "forbidden", "Solo administrador puede ajustar rentas");
  }
  const { id } = await ctx.params;
  const parsed = await parseBody(
    req,
    z.object({
      newMonthlyCents: z.number().int().nonnegative(),
      effectiveDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
    })
  );
  if (!parsed.ok) return parsed.response;

  const result = await changeContractRentWithProration(
    session.organizationId,
    id,
    parsed.data.newMonthlyCents,
    new Date(parsed.data.effectiveDate)
  );
  if (!result.updated) return apiError(404, "not_found", "Contrato no encontrado");
  return Response.json(result);
});
