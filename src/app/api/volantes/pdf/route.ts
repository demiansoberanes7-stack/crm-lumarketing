import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { freeFlyerSheetSchema } from "@/lib/flyer/free";
import { freeArt } from "@/lib/flyer/layout";
import { getBranding } from "@/server/branding";
import { flyerSheetPdf } from "@/server/documents/flyer-pdf";
import { pdfResponse } from "@/server/documents/pdf";
import { freeFlyerPhotoPath } from "@/server/flyers/free";

export const dynamic = "force-dynamic";

/** POST — hoja carta con cuatro volantes de diseño libre. */
export const POST = withPermission("catalog:access", async (session, req: Request) => {
  const body = await parseBody(req, z.object({ designs: freeFlyerSheetSchema }));
  if (!body.ok) return body.response;
  const photos = new Map<string, string[]>(body.data.designs.flatMap(({ photo }) => {
    const path = photo && freeFlyerPhotoPath(session.organizationId, photo);
    return path ? [[photo, [path]]] : [];
  }));
  const branding = await getBranding(session.organizationId);
  return pdfResponse(await flyerSheetPdf(body.data.designs.map(freeArt), photos, branding.name), "volantes.pdf", true);
});
