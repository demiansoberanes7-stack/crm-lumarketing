import { readFileSync } from "fs";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { resolveMediaFile } from "@/server/media-path";

export const PAGE_W = 595.28;
export const PAGE_H = 841.89;
export const MARGIN = 50;
export const CONTENT_W = PAGE_W - MARGIN * 2;

/** Baseline for a separator that clears both columns of a PDF header. */
export function pdfHeaderRuleY(leftContentBottom: number, rightContentBottom: number, gap = 10): number {
  return Math.min(leftContentBottom, rightContentBottom) - gap;
}

export const money = (cents: number, currency = "MXN") => new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(cents / 100);

/** Limpia saltos/caracteres fuera del rango Helvetica (guiones y comillas → ASCII). */
export function clean(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[\r\n\t]/g, " ")
    .replace(/[–—•]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7e\xa0-\xff]/gu, "?");
}

const charWidths = new WeakMap<PDFFont, Map<string, number>>();

/**
 * Ancho con el que el texto queda impreso. `widthOfTextAtSize` descuenta el
 * ajuste entre pares de letras («TA», «11»), pero pdf-lib no lo aplica al
 * dibujar: lo medido salía hasta 4 pt más angosto que lo impreso.
 */
export function textWidth(font: PDFFont, text: string, size: number): number {
  let widths = charWidths.get(font);
  if (!widths) charWidths.set(font, (widths = new Map()));
  let total = 0;
  for (const char of text) {
    let width = widths.get(char);
    if (width === undefined) widths.set(char, (width = font.widthOfTextAtSize(char, 1000)));
    total += width;
  }
  return (total * size) / 1000;
}

/**
 * Parte un texto en líneas que caben en `maxWidth`. Limpia antes de medir:
 * pdf-lib lanza al medir un emoji o un salto de línea, y eso tiraba el PDF.
 */
export function wrapText(raw: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const text = clean(raw);
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    const joined = current ? `${current} ${word}` : word;
    if (textWidth(font, joined, size) <= maxWidth) {
      current = joined;
      continue;
    }
    // No cabe. Si la palabra sola ya es más ancha que la caja (un código de
    // modelo, una URL), se parte por ancho: antes viajera entera y se imprimía
    // sobresaliendo de la columna o fuera del margen derecho.
    if (current) lines.push(current);
    current = "";
    // Primero tras un guion o una diagonal («CONSTRUCTORA-» / «DESARROLLO»);
    // letra por letra solo si el pedazo tampoco cabe.
    for (const piece of word.split(/(?<=[-/_@])/)) {
      if (textWidth(font, current + piece, size) <= maxWidth) {
        current += piece;
        continue;
      }
      if (current) lines.push(current);
      current = "";
      for (const char of piece) {
        if (current && textWidth(font, current + char, size) > maxWidth) {
          lines.push(current);
          current = char;
        } else {
          current += char;
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

/** Igual que `wrapText`, pero respeta los párrafos que escribió la persona. */
export function wrapParagraphs(raw: string, font: PDFFont, size: number, maxWidth: number): string[] {
  return raw
    .split(/\r?\n/)
    .filter((paragraph) => paragraph.trim())
    .flatMap((paragraph) => wrapText(paragraph.trim(), font, size, maxWidth));
}

/**
 * Encoge `size` hasta que `text` quepa en `maxLines` renglones de `maxWidth`.
 * Solo si ni en `minSize` cabe se corta el último renglón con "...".
 */
export function fitLines(
  font: PDFFont,
  text: string,
  size: number,
  maxWidth: number,
  maxLines: number,
  minSize = 5
): { size: number; lines: string[]; cut: boolean } {
  let s = size;
  let lines = wrapText(text, font, s, maxWidth);
  while (lines.length > maxLines && s > minSize) {
    s = Math.max(minSize, s - 0.5);
    lines = wrapText(text, font, s, maxWidth);
  }
  if (lines.length <= maxLines) return { size: s, lines, cut: false };
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1]!;
  while (last.length > 1 && textWidth(font, `${last}...`, s) > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.trimEnd()}...`;
  return { size: s, lines: kept, cut: true };
}

/** Cuántos renglones de `heights` caben, de arriba abajo, en `available`. */
export function linesThatFit(heights: readonly number[], available: number): number {
  let used = 0;
  let count = 0;
  for (const height of heights) {
    if (used + height > available) break;
    used += height;
    count += 1;
  }
  return count;
}

/** Datos del negocio al pie: hasta tres renglones dentro del margen inferior. */
export function drawFooterInfo(
  page: PDFPage,
  font: PDFFont,
  text: string,
  box: { x: number; y: number; maxWidth: number; color: RGB; size?: number }
): void {
  const fitted = fitLines(font, text, box.size ?? 8, box.maxWidth, 1, 6.5);
  const { size, lines } = fitted.cut
    ? fitLines(font, text, 6.5, box.maxWidth, 3, 4.5)
    : fitted;
  lines.forEach((line, index) => {
    page.drawText(line, { x: box.x, y: box.y - index * (size + 1.5), size, font, color: box.color });
  });
}

/**
 * Encoge `size` (en pasos de 0.5) hasta que `text` quepa en `maxWidth`; si
 * aunque en `minSize` sigue pasándose, recorta por la derecha con "...".
 *
 * Los importes se dibujan con esto: con muchos dígitos la cifra crece hacia la
 * izquierda y jamás sobresale de su columna (ni del recuadro naranja).
 */
export function fitText(
  font: PDFFont,
  text: string,
  size: number,
  maxWidth: number,
  minSize = 5
): { size: number; text: string } {
  let s = size;
  while (s > minSize && textWidth(font, text, s) > maxWidth) s -= 0.5;
  if (textWidth(font, text, s) <= maxWidth) return { size: s, text };
  let cut = text;
  while (cut.length > 1 && textWidth(font, `${cut}...`, s) > maxWidth) cut = cut.slice(0, -1);
  return { size: s, text: `${cut}...` };
}

/** Ancho al que se rasteriza un logo SVG (suficiente para un encabezado). */
const SVG_LOGO_WIDTH = 1024;

/**
 * Rasteriza un SVG a PNG embebible. pdf-lib solo admite PNG/JPEG, así que el
 * logo SVG se convierte aquí (local, sin servicios externos) antes de dibujarlo.
 * Devuelve null si el SVG no se puede rasterizar.
 *
 * El import es perezoso a propósito: `@resvg/resvg-js` carga un binario nativo
 * por plataforma, y si ese paquete opcional falta en el despliegue, un import
 * de módulo tumbaba la carga entera de las rutas de PDF. Aquí, en el peor caso,
 * el PDF sale sin logo.
 */
export async function svgToPng(svg: Uint8Array): Promise<Uint8Array | null> {
  try {
    const { Resvg } = await import("@resvg/resvg-js");
    const resvg = new Resvg(Buffer.from(svg).toString("utf8"), {
      fitTo: { mode: "width", value: SVG_LOGO_WIDTH },
    });
    return new Uint8Array(resvg.render().asPng());
  } catch {
    return null;
  }
}

/** Quita el margen vacío (blanco o transparente) con el que suelen subirse los logos: encogía la marca. */
export async function trimLogo(data: Uint8Array): Promise<Uint8Array | null> {
  try {
    const { default: sharp } = await import("sharp");
    const upright = await sharp(data).rotate().ensureAlpha().png().toBuffer();
    const [corner, trimmed] = await Promise.all([
      sharp(upright).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer(),
      sharp(upright).trim({ threshold: 12 }).png().toBuffer({ resolveWithObject: true }),
    ]);
    // Un respiro del mismo fondo, para que la marca no quede cortada al borde.
    const air = Math.round(Math.min(trimmed.info.width, trimmed.info.height) * 0.06);
    const background = { r: corner[0]!, g: corner[1]!, b: corner[2]!, alpha: corner[3]! / 255 };
    return new Uint8Array(await sharp(trimmed.data).extend({ top: air, bottom: air, left: air, right: air, background }).png().toBuffer());
  } catch {
    return null; // Un logo de un solo color o que no se puede leer va como se subió.
  }
}

/**
 * Logo del negocio desde MEDIA_DIR. PNG y JPEG van directos; el SVG se
 * rasteriza para que también entre a los PDF (cotizaciones y proyectos).
 */
export async function tryLoadLogo(
  logoUrl: string | undefined,
  organizationId: string
): Promise<{ data: Uint8Array; mime: string } | null> {
  if (!logoUrl) return null;
  const match = logoUrl.match(/\/([^/]+)$/);
  if (!match) return null;
  const filename = match[1]!;
  const filePath = resolveMediaFile(organizationId, filename);
  if (filePath === null) return null;
  try {
    const data = readFileSync(filePath);
    const ext = filename.split(".").pop()?.toLowerCase();
    if (ext === "svg") {
      const png = await svgToPng(data);
      return png ? { data: (await trimLogo(png)) ?? png, mime: "image/png" } : null;
    }
    const trimmed = await trimLogo(data);
    if (trimmed) return { data: trimmed, mime: "image/png" };
    const mime = ext === "png" ? "image/png" : "image/jpeg";
    return { data: new Uint8Array(data), mime };
  } catch {
    return null;
  }
}

/** PDF paginado, sin navegador ni servicios externos. Texto seleccionable. */
export async function reportPdf(title: string, lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(title); doc.setAuthor("Zorro Tech");
  let page = doc.addPage([595.28, 841.89]);
  let y = 730;
  const clean = (s: string) => s.replace(/[\r\n\t]/g, " ").replace(/[–—]/g, "-").replace(/[^ -\u00ff]/g, "?");
  const header = () => {
    page.drawText("Zorro Tech", { x: 42, y: 795, size: 23, font: bold, color: rgb(.72, .59, .24) });
    const fittedTitle = fitText(bold, clean(title), 12, 511, 7);
    page.drawText(fittedTitle.text, { x: 42, y: 765, size: fittedTitle.size, font: bold });
    page.drawLine({ start: { x: 42, y: 750 }, end: { x: 553, y: 750 }, color: rgb(.72, .59, .24), thickness: 1 });
  };
  header();
  const line = (text: string) => {
    if (y < 65) { page = doc.addPage([595.28, 841.89]); y = 730; header(); }
    page.drawText(text, { x: 42, y, size: 10, font: regular }); y -= 16;
  };
  for (const source of lines) {
    for (const paragraph of source.split("\n")) {
      let buffer = "";
      for (const char of clean(paragraph)) {
        if (textWidth(regular, buffer + char, 10) > 510) { line(buffer); buffer = ""; }
        buffer += char;
      }
      line(buffer);
    }
  }
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const footer = fitText(regular, `Zorro Tech | MXN | ${i + 1} / ${pages.length}`, 9, 511, 6);
    p.drawText(footer.text, { x: 42, y: 35, font: regular, size: footer.size, color: rgb(.4, .4, .4) });
  });
  return doc.save();
}

export function pdfResponse(bytes: Uint8Array, filename: string, download = false) {
  return new Response(new Uint8Array(bytes), { headers: {
    "content-type": "application/pdf",
    "content-disposition": `${download ? "attachment" : "inline"}; filename="${filename.replace(/[^a-zA-Z0-9_.-]/g, "_")}"`,
    "cache-control": "private, no-store",
  } });
}
