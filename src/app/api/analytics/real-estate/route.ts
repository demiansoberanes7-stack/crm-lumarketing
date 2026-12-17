import { apiError } from "@/lib/api";
import { authorizationScope } from "@/lib/auth/resource-access";
import { withBusinessContext } from "@/lib/tenant/request-context";
import { getRealEstateAnalytics } from "@/server/real-estate-analytics/service";
import type { Period } from "@/server/real-estate-analytics/types";

export const dynamic = "force-dynamic";

const PERIODS: readonly string[] = ["30d", "90d", "1y"];

/**
 * Agregados inmobiliarios con alcance explícito: administración ve todo el
 * negocio; asesor ve únicamente lo asignado. No se reemplaza al dashboard
 * existente: es una sección nueva con su propio contrato y caché desactivada.
 */
export const GET = withBusinessContext("contacts:access", async (ctx, req: Request) => {
  const raw = new URL(req.url).searchParams.get("period") ?? "30d";
  if (!PERIODS.includes(raw)) return apiError(422, "invalid_period", "Período inválido");
  const readScope = authorizationScope(ctx, "contacts:read");
  if (readScope.mode === "denied") {
    return apiError(403, "forbidden", "No tienes permiso para ver analítica comercial");
  }
  const data = await getRealEstateAnalytics(ctx.organizationId, raw as Period, {
    userId: ctx.userId,
    admin: readScope.mode === "all",
  });
  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
});
