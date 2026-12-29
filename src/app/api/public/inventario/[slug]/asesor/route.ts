import { apiError } from "@/lib/api";
import { readLimitedBody, requestClientKey } from "@/lib/http/body";
import { checkAnswers, requestSchema } from "@/lib/lead-questions";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { requestAttention } from "@/server/catalog/attention-request";
import { resolveLandingBusiness } from "@/server/catalog/inventory-landing";
import { getDistribution } from "@/server/distribution/settings";

export const dynamic = "force-dynamic";
const WINDOW = 10 * 60_000;

/** Superficie PÚBLICA: solo responde si el negocio encendió su página y el botón de atención. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const business = await resolveLandingBusiness((await params).slug);
  const config = business ? await getDistribution(business.organizationId) : null;
  if (!business || !config?.page.enabled) return apiError(404, "not_found", "Esta página no recibe solicitudes");

  const client = requestClientKey(req);
  const key = `atencion:${business.organizationId}`;
  // Sin la IP (el proxy no la entrega) todas las visitas comparten cuenta: manda el tope del negocio.
  const limits = [{ key, max: 60 }, ...(client === "unknown" ? [] : [{ key: `${key}:${client}`, max: 8 }])];
  for (const limit of limits) {
    if (!(await checkDistributedRateLimit(limit.key, { windowMs: WINDOW, max: limit.max })).allowed) return apiError(429, "rate_limited", "Recibimos muchas solicitudes seguidas. Espera unos minutos e inténtalo de nuevo.");
  }

  let raw: unknown = null;
  try { raw = JSON.parse((await readLimitedBody(req, 16_384)) ?? ""); } catch { /* cae en la validación */ }
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) {
    const fields = Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0] === "answers" ? issue.path[1] : issue.path[0] ?? ""), issue.message]));
    // Todos los avisos juntos: corregir su nombre para enterarse después de otra falta cansa.
    const answers = requestSchema.shape.answers.safeParse((raw as { answers?: unknown } | null)?.answers);
    const checked = answers.success ? checkAnswers(config.page.questions, answers.data) : null;
    if (checked && !checked.ok) Object.assign(fields, checked.fields);
    return Response.json({ error: { code: "invalid", message: "Revisa los datos marcados.", fields } }, { status: 422 });
  }
  // La trampa la llena un robot: se le contesta que sí para que no insista.
  if (parsed.data.website) return Response.json({ ok: true }, { status: 201 });
  const result = await requestAttention(business, config, parsed.data);
  return result.ok
    ? Response.json({ ok: true }, { status: 201 })
    : Response.json({ error: { code: "invalid", message: result.message, fields: result.fields ?? {} } }, { status: result.status });
}
