import { readFileSync } from "fs";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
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

/** Limpia saltos/caracteres fuera del rango Helvetica (guiones → ASCII). */
export function clean(s: string): string {
  return s.replace(/[\r\n\t]/g, " ").replace(/[–—]/g, "-").replace(/[^ -ÿ]/g, "?");
}

/** Parte un texto en líneas que caben en `maxWidth`. */
export function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    const joined = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(joined, size) <= maxWidth) {
      current = joined;
      continue;
    }
    // No cabe. Si la palabra sola ya es más ancha que la caja (un código de
    // modelo, una URL), se parte por ancho: antes viajera entera y se imprimía
    // sobresaliendo de la columna o fuera del margen derecho.
    if (current) lines.push(current);
    current = "";
    let buffer = "";
    for (const char of Array.from(word)) {
      if (buffer && font.widthOfTextAtSize(buffer + char, size) > maxWidth) {
        lines.push(buffer);
        buffer = char;
      } else {
        buffer += char;
      }
    }
    current = buffer;
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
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
  while (s > minSize && font.widthOfTextAtSize(text, s) > maxWidth) s -= 0.5;
  if (font.widthOfTextAtSize(text, s) <= maxWidth) return { size: s, text };
  let cut = text;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, s) > maxWidth) cut = cut.slice(0, -1);
  return { size: s, text: `${cut}...` };
}

/** Ancho al que se rasteriza un logo SVG (suficiente para un encabezado). */
const SVG_LOGO_WIDTH = 512;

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
      return png ? { data: png, mime: "image/png" } : null;
    }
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
        if (regular.widthOfTextAtSize(buffer + char, 10) > 510) { line(buffer); buffer = ""; }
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
