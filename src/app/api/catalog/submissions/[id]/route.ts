import { z } from "zod";
import { apiError, parseBody, withAdmin } from "@/lib/api";
import { reviewSubmission } from "@/server/catalog/submissions";

export const dynamic = "force-dynamic";

/** Publica o rechaza una propiedad que mandó el público. */
export const PATCH = withAdmin(async (session, req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const body = await parseBody(req, z.object({ action: z.enum(["aprobar", "rechazar"]) }));
  if (!body.ok) return body.response;
  const done = await reviewSubmission(session.organizationId, session.userId, (await params).id, body.data.action === "aprobar");
  return done ? Response.json({ ok: true }) : apiError(409, "already_reviewed", "Otra persona ya la revisó.");
});
