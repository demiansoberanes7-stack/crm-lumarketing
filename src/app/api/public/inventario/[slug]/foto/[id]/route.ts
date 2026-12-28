import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { productImageFilesForPdf } from "@/server/catalog/images";
import { findLandingItem, resolveLandingBusiness } from "@/server/catalog/inventory-landing";
import { resolveMediaFile } from "@/server/media-path";

export const dynamic = "force-dynamic";
const SIZE = { width: 1200, height: 630 };

/**
 * La imagen que WhatsApp y Facebook enseñan al compartir la ficha: la foto
 * principal en JPEG y ligera, que es lo que todos aceptan. Sin foto, el logo.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const business = await resolveLandingBusiness(slug);
  const item = business ? await findLandingItem(business, id) : null;
  if (!business || !item) return new Response(null, { status: 404 });
  try {
    const [photo] = await productImageFilesForPdf(business.organizationId, id);
    let image: Buffer;
    if (photo) {
      image = await sharp(photo.data, { limitInputPixels: 60_000_000 }).rotate().resize({ ...SIZE, fit: "cover" }).flatten({ background: "#ffffff" }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
    } else {
      const path = business.logoUrl?.startsWith("/api/media/public/") ? resolveMediaFile(business.organizationId, business.logoUrl.split("/").pop() ?? "") : null;
      if (!path) return new Response(null, { status: 404 });
      image = await sharp(await readFile(path), { density: 300, limitInputPixels: 40_000_000 }).rotate().flatten({ background: "#ffffff" }).trim({ threshold: 12 })
        .resize({ width: 900, height: 430, fit: "contain", background: "#ffffff" }).extend({ top: 100, bottom: 100, left: 150, right: 150, background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
    }
    return new Response(new Uint8Array(image), { headers: { "content-type": "image/jpeg", "x-content-type-options": "nosniff", "cache-control": "public, max-age=3600, stale-while-revalidate=86400" } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
