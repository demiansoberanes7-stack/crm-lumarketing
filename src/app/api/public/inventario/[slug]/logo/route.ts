import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { resolveLandingBusiness } from "@/server/catalog/inventory-landing";
import { resolveMediaFile } from "@/server/media-path";

export const dynamic = "force-dynamic";

/** ¿La esquina está vacía? Un logo con fondo de color propio se deja completo. */
async function emptyCorner(image: Buffer): Promise<boolean> {
  const { data } = await sharp(image).ensureAlpha().extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  return data[3]! < 20 || (data[0]! > 240 && data[1]! > 240 && data[2]! > 240);
}

/** El logo sin el espacio vacío de alrededor: muchos vienen en un cuadro enorme y en la página se veían diminutos. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const business = await resolveLandingBusiness((await params).slug);
  if (!business?.logoUrl) return new Response(null, { status: 404 });
  try {
    const path = resolveMediaFile(business.organizationId, business.logoUrl.split("/").pop() ?? "");
    if (!business.logoUrl.startsWith("/api/media/public/") || !path) throw new Error("no es un archivo propio");
    const source = await sharp(await readFile(path), { density: 300, limitInputPixels: 40_000_000 }).rotate().png().toBuffer();
    const clean = (await emptyCorner(source)) ? sharp(source).trim({ threshold: 12 }) : sharp(source);
    const image = await clean.resize({ width: 960, height: 400, fit: "inside", withoutEnlargement: true }).webp({ quality: 92, alphaQuality: 100 }).toBuffer();
    return new Response(new Uint8Array(image), { headers: { "content-type": "image/webp", "x-content-type-options": "nosniff", "cache-control": "public, max-age=3600, stale-while-revalidate=86400" } });
  } catch {
    // De otro sitio o en un formato raro: se muestra tal cual.
    return new Response(null, { status: 307, headers: { location: business.logoUrl } });
  }
}
