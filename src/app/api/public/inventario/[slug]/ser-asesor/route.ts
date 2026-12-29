import { applicationSchema } from "@/lib/advisor-application";
import { apiError } from "@/lib/api";
import { readLimitedBody, requestClientKey } from "@/lib/http/body";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { applyAsAdvisor } from "@/server/catalog/advisor-applications";
import { resolveLandingBusiness } from "@/server/catalog/inventory-landing";

export const dynamic = "force-dynamic";
const HOUR = 60 * 60_000;

/** Superficie PÚBLICA: alguien pide ser asesor. Solo responde si el negocio encendió su página y este botón. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const business = await resolveLandingBusiness((await params).slug);
  if (!business?.recruits) return apiError(404, "not_found", "Esta página no recibe solicitudes");

  const client = requestClientKey(req);
  const key = `ser-asesor:${business.organizationId}`;
  // Sin la IP (el proxy no la entrega) todas las visitas comparten cuenta: manda el tope del negocio.
  for (const limit of [{ key, max: 40 }, ...(client === "unknown" ? [] : [{ key: `${key}:${client}`, max: 5 }])]) {
    if (!(await checkDistributedRateLimit(limit.key, { windowMs: HOUR, max: limit.max })).allowed) return apiError(429, "rate_limited", "Recibimos muchas solicitudes seguidas. Inténtalo de nuevo en una hora.");
  }
  let raw: unknown = null;
  try { raw = JSON.parse((await readLimitedBody(req, 8_192)) ?? ""); } catch { /* cae en la validación */ }
  const parsed = applicationSchema.safeParse(raw);
  if (!parsed.success) {
    const fields = Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0] ?? ""), issue.message]));
    return Response.json({ error: { code: "invalid", message: "Revisa los datos marcados.", fields } }, { status: 422 });
  }
  // La trampa la llena un robot: se le contesta que sí para que no insista.
  if (!parsed.data.website && (await applyAsAdvisor(business.organizationId, parsed.data)) === "full") return apiError(503, "full", "Por ahora no podemos recibir más solicitudes. Inténtalo en unos días.");
  return Response.json({ ok: true }, { status: 201 });
}
