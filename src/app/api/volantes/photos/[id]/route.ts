import { readFile } from "node:fs/promises";
import { apiError, withPermission } from "@/lib/api";
import { freeFlyerPhotoPath } from "@/server/flyers/free";

export const dynamic = "force-dynamic";

export const GET = withPermission("catalog:access", async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const path = freeFlyerPhotoPath(session.organizationId, (await ctx.params).id);
  const bytes = path ? await readFile(path).catch(() => null) : null;
  if (!bytes) return apiError(404, "not_found", "La foto ya no existe.");
  return new Response(new Uint8Array(bytes), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" } });
});
