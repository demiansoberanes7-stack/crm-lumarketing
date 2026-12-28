import sharp from "sharp";
import { GET as favicon } from "../favicon/route";

export const dynamic = "force-dynamic";

const SIZES = [180, 192, 512];

/** El icono del negocio como PNG cuadrado y sin transparencia: el teléfono rellena de negro lo transparente. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const asked = Number(url.searchParams.get("size"));
  const size = SIZES.includes(asked) ? asked : 192;
  const source = Buffer.from(await (await favicon(req)).arrayBuffer());
  // Android recorta el icono en círculo: con margen, el logo no pierde las orillas.
  const inner = url.searchParams.has("margen") ? Math.round(size * 0.7) : size;
  const png = async (input: Buffer) => {
    const image = await sharp(input, { density: 512, limitInputPixels: 40_000_000 }).rotate().ensureAlpha().png().toBuffer();
    // Con fondo propio se rellena de su color; transparente, de blanco. Así no queda un cuadrito dentro de otro.
    const corner = await sharp(image).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
    const background = corner[3]! > 250 ? { r: corner[0]!, g: corner[1]!, b: corner[2]! } : "#ffffff";
    const before = Math.floor((size - inner) / 2), after = Math.ceil((size - inner) / 2);
    return sharp(image).resize(inner, inner, { fit: "contain", background }).flatten({ background })
      .extend({ top: before, bottom: after, left: before, right: after, background }).png().toBuffer();
  };
  // Un .ico no se puede leer aquí: mejor una «A» clara que un icono roto.
  const body = await png(source).catch(() => png(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#111827"/><path d="M14 50 32 14l18 36M22 38h20" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/></svg>')));
  return new Response(new Uint8Array(body), { headers: { "content-type": "image/png", "x-content-type-options": "nosniff", "cache-control": url.searchParams.has("v") ? "private, max-age=31536000, immutable" : "private, no-cache" } });
}
