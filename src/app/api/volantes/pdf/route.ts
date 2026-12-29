import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { freeFlyerSheetSchema } from "@/lib/flyer/free";
import { freeArt } from "@/lib/flyer/layout";
import { getBranding } from "@/server/branding";
import { flyerSheetPdf } from "@/server/documents/flyer-pdf";
import { pdfResponse } from "@/server/documents/pdf";
import { businessFlyerLogo, flyerLogoFiles } from "@/server/flyers/logo";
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
  const [branding, businessLogo] = await Promise.all([getBranding(session.organizationId), businessFlyerLogo(session.organizationId)]);
  const arts = body.data.designs.map((design) => freeArt(design, businessLogo));
  const logos = await flyerLogoFiles(session.organizationId, arts);
  return pdfResponse(await flyerSheetPdf(arts, photos, branding.name, logos), "volantes.pdf", true);
});
