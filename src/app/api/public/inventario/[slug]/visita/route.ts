import { getSessionOrNull } from "@/lib/auth/session";
import { readLimitedBody, requestClientKey } from "@/lib/http/body";
import { landingHitSchema } from "@/lib/landing-metrics";
import { checkRateLimit } from "@/lib/rate-limit";
import { resolveLandingBusiness } from "@/server/catalog/inventory-landing";
import { recordLandingHit } from "@/server/catalog/landing-metrics";

export const dynamic = "force-dynamic";

const done = () => new Response(null, { status: 204 });

/** Superficie PÚBLICA: cuenta una visita del catálogo. Contesta igual cuente o no, para no dar pistas. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const client = requestClientKey(req);
  // Sin la IP todas las visitas comparten cuenta: el tope es más alto.
  if (!checkRateLimit(`visita:${slug.slice(0, 64)}:${client}`, { windowMs: 60_000, max: client === "unknown" ? 600 : 120 }).allowed) return done();
  if (/bot|crawl|spider|preview|facebookexternalhit|whatsapp/i.test(req.headers.get("user-agent") ?? "bot")) return done();
  const text = await readLimitedBody(req, 1024);
  let raw: unknown = null;
  try { raw = JSON.parse(text ?? ""); } catch { return done(); }
  const hit = landingHitSchema.safeParse(raw);
  if (!hit.success) return done();
  const business = await resolveLandingBusiness(slug);
  if (!business) return done();
  // Las visitas del propio equipo no son interés de un cliente.
  if ((await getSessionOrNull())?.organizationId === business.organizationId) return done();
  await recordLandingHit(business, hit.data);
  return done();
}
