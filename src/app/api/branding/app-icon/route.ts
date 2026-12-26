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
  const png = (input: Buffer) => sharp(input, { density: 512, limitInputPixels: 40_000_000 })
    .resize(inner, inner, { fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" })
    .extend({ top: Math.floor((size - inner) / 2), bottom: Math.ceil((size - inner) / 2), left: Math.floor((size - inner) / 2), right: Math.ceil((size - inner) / 2), background: "#ffffff" })
    .png().toBuffer();
  // Un .ico no se puede leer aquí: mejor una «A» clara que un icono roto.
  const body = await png(source).catch(() => png(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#111827"/><path d="M14 50 32 14l18 36M22 38h20" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/></svg>')));
  return new Response(new Uint8Array(body), { headers: { "content-type": "image/png", "x-content-type-options": "nosniff", "cache-control": "private, max-age=3600" } });
}
