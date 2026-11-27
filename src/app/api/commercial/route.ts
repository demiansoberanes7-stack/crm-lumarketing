import { apiError, withAuth } from "@/lib/api";
import { queryCommercial } from "@/server/commercial/query";

export const dynamic = "force-dynamic";

/** CRM comercial (ventas, embudo, operación y calidad) del tenant autenticado. */
export const GET = withAuth(async (session, req: Request) => {
  const url = new URL(req.url);
  const period = url.searchParams.get("period") ?? "30d";
  if (!["7d", "30d", "90d", "1y"].includes(period)) {
    return apiError(422, "invalid_period", "Período inválido");
  }
  const data = await queryCommercial(session.organizationId, {
    period,
    channelId: url.searchParams.get("channelId")?.trim() || null,
  });
  return Response.json(data);
});
