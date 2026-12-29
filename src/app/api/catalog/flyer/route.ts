import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { propertyArt } from "@/lib/flyer/layout";
import { FLYERS_PER_SHEET, flyerDocSchema, savedFlyerSchema } from "@/lib/flyer/model";
import { getBranding } from "@/server/branding";
import { canUseProducts, flyerPhotoFiles, getFlyerSetup, saveFlyers } from "@/server/catalog/flyers";
import { businessFlyerLogo, flyerLogoFiles } from "@/server/flyers/logo";
import { flyerSheetPdf } from "@/server/documents/flyer-pdf";
import { pdfResponse } from "@/server/documents/pdf";

export const dynamic = "force-dynamic";

const NOT_FOUND = "Una de las propiedades ya no está disponible.";

/** GET — plantillas, asesores y volantes guardados que necesita el editor. */
export const GET = withPermission("catalog:access", async (session, req: Request) => {
  const origin = new URL(process.env.APP_BASE_URL ?? req.url).origin;
  return Response.json(await getFlyerSetup(session, origin));
});

const saveSchema = z.object({
  flyers: z.array(savedFlyerSchema).min(1).max(FLYERS_PER_SHEET)
    .refine((flyers) => new Set(flyers.map((flyer) => flyer.productId)).size === flyers.length, "Hay propiedades repetidas"),
});

/** PUT — guarda el volante en su propiedad. */
export const PUT = withPermission("catalog:access", async (session, req: Request) => {
  const body = await parseBody(req, saveSchema);
  if (!body.ok) return body.response;
  if (!(await canUseProducts(session, body.data.flyers.map((flyer) => flyer.productId)))) return apiError(404, "not_found", NOT_FOUND);
  await saveFlyers(session, body.data.flyers);
  return Response.json({ ok: true });
});

const printSchema = z.object({ flyers: z.array(flyerDocSchema).length(FLYERS_PER_SHEET) });

/** POST — PDF de la hoja carta con los cuatro volantes. */
export const POST = withPermission("catalog:access", async (session, req: Request) => {
  const body = await parseBody(req, printSchema);
  if (!body.ok) return body.response;
  const { flyers } = body.data;
  const productIds = [...new Set(flyers.map((flyer) => flyer.productId))];
  if (!(await canUseProducts(session, productIds))) return apiError(404, "not_found", NOT_FOUND);
  const photos = await flyerPhotoFiles(session.organizationId, productIds);
  if (flyers.some((flyer) => flyer.photoIds.some((id) => photos.get(id)?.productId !== flyer.productId))) {
    return apiError(400, "invalid_photos", "Selecciona fotos que pertenezcan a la propiedad.");
  }
  const [branding, businessLogo] = await Promise.all([getBranding(session.organizationId), businessFlyerLogo(session.organizationId)]);
  const arts = flyers.map((flyer) => propertyArt(flyer, businessLogo));
  const pdf = await flyerSheetPdf(arts, new Map([...photos].map(([id, photo]) => [id, photo.paths])), branding.name, await flyerLogoFiles(session.organizationId, arts));
  return pdfResponse(pdf, "volantes.pdf", true);
});
