import { z } from "zod";
import { apiError } from "@/lib/api";
import { withManager } from "@/server/auth/advisor-scope";
import { decideMatch } from "@/server/traceability/match";
import { dataQuality } from "@/server/traceability/quality";

export const dynamic = "force-dynamic";

/** Qué datos están incompletos, repetidos o atrasados. Solo propietario y administradores. */
export const GET = withManager(async (session) => Response.json(await dataQuality(session.organizationId)));

const id = z.string().min(1).max(255);
const decisionSchema = z.object({ contactos: z.tuple([id, id]), decision: z.enum(["misma_persona", "distintas"]) }).strict();

export const POST = withManager(async (session, req: Request) => {
  const parsed = decisionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(422, "invalid", "Falta elegir las dos fichas y la decisión.");
  const saved = await decideMatch(session.organizationId, session.userId, parsed.data.contactos, parsed.data.decision);
  return saved ? Response.json({ ok: true }) : apiError(404, "not_found", "Una de las dos fichas ya no existe.");
});
