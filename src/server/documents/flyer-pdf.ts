import { readFile } from "node:fs/promises";
import { LineCapStyle, LineJoinStyle, PDFDocument, StandardFonts, rgb, setCharacterSpacing, setLineJoin, type PDFImage } from "pdf-lib";
import { FLYER_H, FLYER_W, layoutFlyer, SHEET_H, SHEET_W, type FlyerArt } from "@/lib/flyer/layout";

/** Píxeles CSS (96 por pulgada) a puntos PDF (72 por pulgada). */
const K = 0.75;
/** Resolución de las fotos: 3.2 px por px CSS ≈ 300 puntos por pulgada. */
const PHOTO_SCALE = 3.2;

const color = (hex: string) => rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);

function roundedPath(w: number, h: number, radius: number): string {
  const r = Math.min(radius, w / 2, h / 2);
  if (r <= 0) return `M0 0H${w}V${h}H0Z`;
  return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
}

async function cropPhoto(paths: string[], w: number, h: number, radius: number, background: string): Promise<Uint8Array | null> {
  const { default: sharp } = await import("sharp");
  const width = Math.round(w * PHOTO_SCALE);
  const height = Math.round(h * PHOTO_SCALE);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius * PHOTO_SCALE}"/></svg>`);
  for (const path of paths) {
    try {
      const rounded = await sharp(await readFile(path)).rotate().resize(width, height, { fit: "cover" })
        .ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
      return new Uint8Array(await sharp(rounded).flatten({ background }).jpeg({ quality: 88 }).toBuffer());
    } catch { /* Archivo ilegible: se intenta la siguiente variante. */ }
  }
  return null;
}

/** Hoja carta con cuatro volantes y guías de corte. `photoFiles` da las rutas de cada foto, en orden de preferencia. */
export async function flyerSheetPdf(flyers: readonly FlyerArt[], photoFiles: ReadonlyMap<string, string[]>, author: string, logoFiles: ReadonlyMap<string, Uint8Array> = new Map()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Volantes");
  doc.setAuthor(author);
  const page = doc.addPage([SHEET_W * K, SHEET_H * K]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  page.pushOperators(setLineJoin(LineJoinStyle.Round));

  // El mismo recorte se repite en los cuatro volantes: se incrusta una sola vez.
  const photos = new Map<string, Promise<PDFImage | null>>();
  const photo = (id: string, w: number, h: number, r: number, background: string) => {
    const key = `${id}:${w}:${h}:${r}:${background}`;
    let pending = photos.get(key);
    if (!pending) {
      pending = cropPhoto(photoFiles.get(id) ?? [], w, h, r, background).then((bytes) => bytes ? doc.embedJpg(bytes) : null);
      photos.set(key, pending);
    }
    return pending;
  };

  const logos = new Map<string, PDFImage>();
  for (const [id, png] of logoFiles) {
    const image = await doc.embedPng(png).catch(() => null);
    if (image) logos.set(id, image);
  }

  for (const [index, flyer] of flyers.entries()) {
    const px = (x: number) => ((index % 2) * FLYER_W + x) * K;
    const py = (y: number) => (SHEET_H - Math.floor(index / 2) * FLYER_H - y) * K;
    if (flyer.background !== "#ffffff") {
      page.drawRectangle({ x: px(0), y: py(FLYER_H), width: FLYER_W * K, height: FLYER_H * K, color: color(flyer.background) });
    }
    for (const op of layoutFlyer(flyer).ops) {
      if (op.kind === "rect") {
        page.drawSvgPath(roundedPath(op.w, op.h, op.r ?? 0), {
          x: px(op.x), y: py(op.y), scale: K,
          ...(op.fill ? { color: color(op.fill) } : {}),
          ...(op.stroke ? { borderColor: color(op.stroke), borderWidth: op.strokeWidth } : {}),
        });
      } else if (op.kind === "text") {
        if (op.spacing) page.pushOperators(setCharacterSpacing(op.spacing * K));
        page.drawText(op.text, { x: px(op.x), y: py(op.y), size: op.size * K, font: op.bold ? bold : regular, color: color(op.fill) });
        if (op.spacing) page.pushOperators(setCharacterSpacing(0));
      } else if (op.kind === "icon") {
        page.drawSvgPath(op.d, { x: px(op.x), y: py(op.y), scale: (op.size / 24) * K, borderColor: color(op.stroke), borderWidth: op.strokeWidth, borderLineCap: LineCapStyle.Round });
      } else if (op.kind === "logo") {
        const image = logos.get(op.logoId);
        if (image) {
          // La forma real manda: el logo nunca sale estirado.
          const scale = Math.min(op.w / image.width, op.h / image.height);
          const [w, h] = [image.width * scale, image.height * scale];
          page.drawImage(image, { x: px(op.x + (op.w - w) / 2), y: py(op.y + (op.h + h) / 2), width: w * K, height: h * K });
        }
      } else if (op.kind === "qr") {
        page.drawSvgPath(op.d, { x: px(op.x), y: py(op.y), scale: (op.size / op.modules) * K, color: rgb(0, 0, 0) });
      } else {
        const image = await photo(op.photoId, op.w, op.h, op.r, op.background);
        const box = { x: px(op.x), y: py(op.y + op.h), width: op.w * K, height: op.h * K };
        if (image) page.drawImage(image, box);
        else page.drawRectangle({ ...box, color: color("#e9ecf3") });
      }
    }
  }

  const guide = { color: rgb(0.72, 0.74, 0.8), thickness: 0.5, dashArray: [3, 3] };
  const inset = 14.4;
  page.drawLine({ start: { x: FLYER_W * K, y: inset }, end: { x: FLYER_W * K, y: SHEET_H * K - inset }, ...guide });
  page.drawLine({ start: { x: inset, y: FLYER_H * K }, end: { x: SHEET_W * K - inset, y: FLYER_H * K }, ...guide });
  return doc.save();
}
