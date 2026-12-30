import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { decide } from "@/server/assistant/execute";
import { assistantOn } from "@/server/assistant/settings";

export const dynamic = "force-dynamic";

const decisionSchema = z.object({ decision: z.enum(["hacer", "descartar"]) }).strict();

/** «Hacer» o «Descartar» lo que propuso la IA. Repetirlo devuelve cómo quedó, sin volver a hacerlo. */
export const POST = withAuth(async (session, req: Request, { params }: { params: Promise<{ id: string }> }) => {
  if (!assistantOn()) return new Response(null, { status: 404 });
  const body = await parseBody(req, decisionSchema);
  if (!body.ok) return body.response;
  const proposal = await decide(session, (await params).id, body.data.decision);
  return proposal ? Response.json({ proposal }) : apiError(404, "not_found", "Esa propuesta ya no existe");
});
