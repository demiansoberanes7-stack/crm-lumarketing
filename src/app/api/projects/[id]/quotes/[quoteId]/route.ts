import { withOwnRecord } from "@/server/auth/advisor-scope";
import { unlinkProjectQuote } from "@/server/projects/quotes";
import { projectErrorResponse } from "@/server/projects/errors";

export const dynamic = "force-dynamic";

/** Desanidar: quita el vínculo, no borra la cotización ni el proyecto. */
export const DELETE = withOwnRecord("project", "Proyecto no encontrado", async (session, _req, { params }: { params: Promise<{ id: string; quoteId: string }> }) => {
  const { id, quoteId } = await params;
  try {
    await unlinkProjectQuote(session.organizationId, id, quoteId);
    return Response.json({ ok: true });
  } catch (error) {
    return projectErrorResponse(error);
  }
});
