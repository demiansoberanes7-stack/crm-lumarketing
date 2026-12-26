import { apiError, withOwner } from "@/lib/api";
import { isGoogleService } from "@/lib/google-services";
import { googleAnswer } from "@/server/google/http";
import { googleReport } from "@/server/google/services";

export const dynamic = "force-dynamic";

export const GET = withOwner(async (session, req: Request) => {
  const params = new URL(req.url).searchParams;
  const service = params.get("service");
  if (!isGoogleService(service)) return apiError(422, "service", "Servicio desconocido.");
  const days = [7, 28, 90].includes(Number(params.get("days"))) ? Number(params.get("days")) : 28;
  return googleAnswer(async () => ({ report: await googleReport(session.organizationId, service, days) }));
});
