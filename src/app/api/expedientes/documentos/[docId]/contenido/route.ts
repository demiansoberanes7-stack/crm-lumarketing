import { apiError, withPermission } from "@/lib/api";
import { canPreviewDocument } from "@/lib/expedientes-documentos";
import { readExpedienteDocumentWithAudit } from "@/server/expedientes/service";

export const dynamic = "force-dynamic";

function safeFilename(name: string): string {
  const fallback = name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 180) || "documento";
  return fallback.startsWith(".") ? `documento${fallback}` : fallback;
}

export const GET = withPermission("expedientes", "view",async (session, req: Request, ctx: { params: Promise<{ docId: string }> }) => {
  const { docId } = await ctx.params;
  const result = await readExpedienteDocumentWithAudit(session.organizationId, session, docId);
  if (!result.ok) return apiError(result.status, result.code, "No disponible");

  const forceDownload = new URL(req.url).searchParams.get("disposition") === "attachment";
  const inline = !forceDownload && canPreviewDocument(result.mimeType);
  const fallback = safeFilename(result.name);
  const encoded = encodeURIComponent(fallback).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return new Response(new Uint8Array(result.bytes), {
    status: 200,
    headers: {
      "Content-Type": result.mimeType,
      "Content-Length": String(result.sizeBytes),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${fallback}"; filename*=UTF-8''${encoded}`,
      "Cache-Control": "private, no-store",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
    },
  });
});
