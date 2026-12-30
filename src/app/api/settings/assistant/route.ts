import { levelChangeSchema } from "@/lib/assistant/capabilities";
import { parseBody, withOwner } from "@/lib/api";
import { assistantOn, getLevels, saveLevel } from "@/server/assistant/settings";

export const dynamic = "force-dynamic";

/** Qué puede hacer la IA de apoyo. Solo el propietario lo cambia. */
export const GET = withOwner(async (session) =>
  assistantOn() ? Response.json({ levels: await getLevels(session.organizationId) }) : new Response(null, { status: 404 }));

export const PUT = withOwner(async (session, req: Request) => {
  if (!assistantOn()) return new Response(null, { status: 404 });
  const body = await parseBody(req, levelChangeSchema);
  if (!body.ok) return body.response;
  await saveLevel(session.organizationId, session.userId, body.data.capability, body.data.level);
  return Response.json({ levels: await getLevels(session.organizationId) });
});
