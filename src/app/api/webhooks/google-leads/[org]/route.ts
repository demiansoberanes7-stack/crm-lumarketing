import { googleLeadSchema } from "@/lib/google-form-lead";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { receiveGoogleLead } from "@/server/google-leads/service";

export const dynamic = "force-dynamic";

const MAX_BYTES = 64 * 1024;
const message = (status: number, text: string) => Response.json({ message: text }, { status });

/**
 * Formularios de Google Ads. Respuestas que pide Google: 200 `{}` recibido, 4XX no
 * reintentar, 5XX reintentar. Un negocio que no existe y una clave mala dicen lo mismo.
 */
export async function POST(req: Request, { params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  if (!/^[\w-]{1,255}$/.test(org)) return message(403, "Clave no válida");
  const limit = await checkDistributedRateLimit(`google-leads:${org}`, { windowMs: 60_000, max: 120 });
  if (!limit.allowed) return message(503, "Demasiados envíos, vuelve a intentar");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return message(413, "Envío demasiado grande");
  const text = await req.text();
  if (text.length > MAX_BYTES) return message(413, "Envío demasiado grande");
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return message(400, "JSON no válido"); }
  const body = googleLeadSchema.safeParse(raw);
  if (!body.success) return message(400, "Faltan datos del formulario");
  try {
    const result = await receiveGoogleLead(org, body.data);
    if (result === "denied") return message(403, "Clave no válida");
    if (result === "busy") return message(503, "En proceso, vuelve a intentar");
    return Response.json({});
  } catch (error) {
    console.error("[google-leads] no se pudo dar de alta:", error instanceof Error ? error.message : "error");
    return message(500, "No se pudo registrar, vuelve a intentar");
  }
}
