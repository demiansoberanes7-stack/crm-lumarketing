import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { periodKeySchema } from "@/server/rentas/domain";
import { rentalErrorResponse } from "@/server/rentas/http";
import { generateMonthlyCharge, listRentalCharges } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const GET = withPermission("rentas", "view",async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  try {
    if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
    const { id } = await ctx.params;
    const charges = await listRentalCharges(session.organizationId, session, id);
    return Response.json({ charges });
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

export const POST = withPermission("rentas", "create",async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  try {
    if (normalizarRol(session.role) !== "administrador") {
      return apiError(403, "forbidden", "Solo administrador puede emitir cobros");
    }
    const { id } = await ctx.params;
    const parsed = await parseBody(req, z.object({ periodKey: periodKeySchema }));
    if (!parsed.ok) return parsed.response;
    const result = await generateMonthlyCharge(session.organizationId, session, id, parsed.data.periodKey);
    return Response.json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return rentalErrorResponse(error);
  }
});
