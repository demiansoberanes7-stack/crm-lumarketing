import { apiError, withAuth } from "@/lib/api";
import { readExpedienteDocumentWithAudit } from "@/server/expedientes/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session, _req: Request, ctx: { params: Promise<{ docId: string }> }) => {
  const { docId } = await ctx.params;
  const res = await readExpedienteDocumentWithAudit(session.organizationId, session, docId);
  if (!res.ok) {
    return apiError(res.status, res.code, "No disponible");
  }
  return new Response(new Uint8Array(res.bytes), {
    status: 200,
    headers: {
      "Content-Type": res.mimeType,
      "Content-Disposition": `inline; filename="${encodeURIComponent(res.name)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
