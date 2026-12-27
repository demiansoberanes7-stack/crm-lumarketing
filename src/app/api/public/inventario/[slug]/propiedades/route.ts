import { apiError } from "@/lib/api";
import { requestClientKey } from "@/lib/http/body";
import { SUBMISSION_MAX_BYTES, SUBMISSION_MAX_PHOTOS, submissionSchema } from "@/lib/property-submission";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { resolveLandingBusiness } from "@/server/catalog/inventory-landing";
import { submitProperty } from "@/server/catalog/submissions";

export const dynamic = "force-dynamic";

const HOUR = 60 * 60_000;
const busy = () => apiError(429, "rate_limited", "Recibimos muchas propiedades seguidas. Inténtalo de nuevo en una hora.");

/**
 * Superficie PÚBLICA: cualquiera manda una propiedad, sin cuenta. Solo responde
 * si el negocio encendió su página y aceptó recibirlas; lo que llega queda en
 * borrador y nada de esta ruta publica.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const business = await resolveLandingBusiness((await params).slug);
  if (!business?.submissions) return apiError(404, "not_found", "Esta página no recibe propiedades");
  const org = business.organizationId;

  const declared = Number(req.headers.get("content-length"));
  if (!Number.isFinite(declared) || declared <= 0) return apiError(411, "length_required", "No se pudo leer el formulario");
  if (declared > SUBMISSION_MAX_BYTES) return apiError(413, "too_large", "Las fotos pesan demasiado. Quita algunas e inténtalo de nuevo.");
  if (!(req.headers.get("content-type") ?? "").includes("multipart/form-data")) return apiError(422, "invalid_type", "No se pudo leer el formulario");

  // Sin la IP (el proxy no la entrega) todas las visitas comparten cuenta: el tope es más alto.
  const client = requestClientKey(req);
  const perClient = await checkDistributedRateLimit(`propuesta:${org}:${client}`, { windowMs: HOUR, max: client === "unknown" ? 40 : 6 });
  if (!perClient.allowed) return busy();

  const form = await req.formData().catch(() => null);
  if (!form) return apiError(422, "invalid_body", "No se pudo leer el formulario");
  // La trampa la llena un robot: se le contesta que sí para que no insista.
  if (form.get("website")) return Response.json({ ok: true, rejectedPhotos: 0 }, { status: 201 });

  const parsed = submissionSchema.safeParse(Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === "string")));
  if (!parsed.success) {
    const fields = Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0] ?? ""), issue.message]));
    return Response.json({ error: { code: "invalid", message: "Revisa los datos marcados.", fields } }, { status: 422 });
  }
  const files = form.getAll("photos").filter((value): value is File => value instanceof File && value.size > 0);
  if (files.length > SUBMISSION_MAX_PHOTOS) return apiError(422, "too_many", `Puedes mandar hasta ${SUBMISSION_MAX_PHOTOS} fotos.`);

  const perBusiness = await checkDistributedRateLimit(`propuesta:${org}`, { windowMs: 24 * HOUR, max: 60 });
  if (!perBusiness.allowed) return busy();

  const result = await submitProperty(org, parsed.data, await Promise.all(files.map(async (file) => new Uint8Array(await file.arrayBuffer()))));
  if (!result.ok) return apiError(503, "full", "Por ahora no podemos recibir más propiedades. Inténtalo en unos días.");
  return Response.json({ ok: true, rejectedPhotos: result.rejectedPhotos }, { status: 201 });
}
