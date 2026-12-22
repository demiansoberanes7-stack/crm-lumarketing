import { apiError, withPermission } from "@/lib/api";
import { generarFichaPdf } from "@/server/propiedades/pdf";

export const dynamic = "force-dynamic";

export const GET = withPermission("propiedades", "view", async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const res = await generarFichaPdf(session.organizationId, session, id);
  if (!res.ok) return apiError(res.status, "not_found", "Propiedad no disponible");
  return new Response(new Uint8Array(res.bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${res.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
