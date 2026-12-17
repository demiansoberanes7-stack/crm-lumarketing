import { readFile } from "node:fs/promises";
import { apiError } from "@/lib/api";
import { withBusinessContext } from "@/lib/tenant/request-context";
import { resolveMediaFile } from "@/server/media-path";
import { getContactAttachment } from "@/modules/contacts/public";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string; noteId: string; attachmentId: string }> };

export const GET = withBusinessContext("contacts:access", async (tenant, _req: Request, ctx: Params) => {
  const { id, noteId, attachmentId } = await ctx.params;
  const attachment = await getContactAttachment(tenant, id, noteId, attachmentId);
  if (!attachment) {
    return apiError(404, "not_found", "Evidencia no encontrada.");
  }

  const file = resolveMediaFile(tenant.organizationId, ...attachment.storagePath.split("/"));
  if (!file) return apiError(404, "not_found", "Evidencia no encontrada.");
  let bytes: Buffer;
  try { bytes = await readFile(file); } catch { return apiError(404, "not_found", "Evidencia no encontrada."); }
  return new Response(new Uint8Array(bytes), { headers: {
    "Content-Type": attachment.mimeType,
    "Content-Length": String(bytes.length),
    "Content-Disposition": "inline",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
});
