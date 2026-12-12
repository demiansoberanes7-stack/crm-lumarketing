import { readFile } from "node:fs/promises";
import { asc, eq } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { apiError, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { catalogImageUrl } from "@/lib/product-images";
import { formatMoneyCents } from "@/lib/money";
import { safeFichaText } from "@/lib/catalog/ficha-text";
import { resolveMediaFile } from "@/server/media-path";
import { ensureCatalogFichaSchema } from "@/server/catalog/ficha-schema";
import { getCatalogProduct } from "@/server/catalog/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const HEADER = rgb(0.22, 0.25, 0.29);
const ACCENT = rgb(0.42, 0.45, 0.5);
const INK = rgb(0.07, 0.09, 0.13);
const GRAY = rgb(0.42, 0.45, 0.5);
const LIGHT = rgb(0.96, 0.97, 0.98);
const LINE = rgb(0.85, 0.87, 0.9);
const WHITE = rgb(1, 1, 1);

/** Fotos enormes no caben en una ficha PDF sin inflarla o hacer fallar pdf-lib. */
const MAX_PDF_IMAGE_SIDE = 6000;
const MAX_PDF_IMAGE_PIXELS = 24_000_000;

function fichaSlug(name: string): string {
  return name
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "producto";
}

export const GET = withPermission("catalog:access", async (session, req: Request, ctx: Context) => {
  await ensureCatalogFichaSchema();
  const { id } = await ctx.params;
  const product = await getCatalogProduct(session.organizationId, id);
  if (!product) return apiError(404, "not_found", "Ficha no encontrada");

  const imageRows = await getDb()
    .select({
      storagePath: schema.productImage.storagePath,
      mimeType: schema.productImage.mimeType,
      altText: schema.productImage.altText,
      width: schema.productImage.width,
      height: schema.productImage.height,
    })
    .from(schema.productImage)
    .where(
      scoped(
        schema.productImage.organizationId,
        session.organizationId,
        eq(schema.productImage.productId, id)
      )
    )
    .orderBy(asc(schema.productImage.position), asc(schema.productImage.createdAt))
    .limit(4);

  if (new URL(req.url).searchParams.get("format") === "json") {
    const payload = {
      id: product.id,
      nombre: product.name,
      tipo: product.tipo,
      estado: product.estado,
      precio: {
        centavos: product.price,
        moneda: product.currency ?? "MXN",
        formato: formatMoneyCents(product.price, product.currency ?? "MXN"),
      },
      resumen: product.shortDescription ?? null,
      descripcion: product.description ?? null,
      caracteristicas: product.caracteristicas ?? {},
      fotos: imageRows.map((image) => ({
        url: catalogImageUrl(session.organizationId, image.storagePath),
        mimeType: image.mimeType,
        altText: image.altText ?? null,
        ancho: image.width,
        alto: image.height,
      })),
      generado: new Date().toISOString(),
    };
    return Response.json(payload, {
      headers: {
        "Content-Disposition": `attachment; filename="ficha-${fichaSlug(product.name)}.json"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const doc = await PDFDocument.create();
  doc.setTitle(`Ficha · ${product.name}`);
  doc.setAuthor("Lumark Propiedades");
  doc.setSubject("Ficha de inventario inmobiliario");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const width = 595;
  const height = 842;
  const margin = 48;
  const contentWidth = width - margin * 2;

  let page = doc.addPage([width, height]);
  let y = height - 104;

  function drawBand(target: typeof page) {
    target.drawRectangle({ x: 0, y: height - 62, width, height: 62, color: HEADER });
    target.drawText("LUMARK PROPIEDADES", {
      x: margin,
      y: height - 27,
      size: 10,
      font: bold,
      color: WHITE,
    });
    target.drawText("Ficha tecnica de propiedad", {
      x: margin,
      y: height - 46,
      size: 14,
      font: bold,
      color: WHITE,
    });
    target.drawRectangle({ x: 0, y: height - 66, width, height: 4, color: ACCENT });
  }

  drawBand(page);

  function newPage() {
    page = doc.addPage([width, height]);
    drawBand(page);
    y = height - 104;
  }

  function ensure(space: number) {
    if (y - space < 90) newPage();
  }

  function text(
    value: string,
    options: { font?: typeof regular; size?: number; color?: typeof INK; x?: number } = {}
  ) {
    const font = options.font ?? regular;
    const size = options.size ?? 10.5;
    page.drawText(safeFichaText(value), {
      x: options.x ?? margin,
      y,
      size,
      font,
      color: options.color ?? INK,
    });
    y -= size + 7;
  }

  function wrap(value: string, font = regular, size = 10.5, color = INK) {
    const clean = safeFichaText(value).replace(/\s+/g, " ").trim();
    if (!clean) return;
    for (const line of wrappedLines(clean, font, size, contentWidth)) {
      text(line, { font, size, color });
    }
  }

  function wrappedLines(value: string, font: typeof regular, size: number, maxWidth: number): string[] {
    const lines: string[] = [];
    let line = "";
    for (const word of value.split(" ")) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const char of word) {
        const chunk = line + char;
        if (font.widthOfTextAtSize(chunk, size) > maxWidth && line) {
          lines.push(line);
          line = char;
        } else {
          line = chunk;
        }
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawTitle(value: string) {
    const size = 16;
    const words = safeFichaText(value).replace(/\s+/g, " ").trim().split(" ");
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (bold.widthOfTextAtSize(candidate, size) > contentWidth && line) {
        text(line, { font: bold, size, color: INK });
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) text(line, { font: bold, size, color: INK });
    y -= 4;
  }

  async function loadImages() {
    const loaded: Array<{ image: Awaited<ReturnType<typeof doc.embedJpg>>; alt: string }> = [];
    for (const row of imageRows) {
      const pixels = row.width && row.height ? row.width * row.height : null;
      if (
        (row.width ?? 0) > MAX_PDF_IMAGE_SIDE ||
        (row.height ?? 0) > MAX_PDF_IMAGE_SIDE ||
        (pixels ?? 0) > MAX_PDF_IMAGE_PIXELS
      ) continue;
      const absolute = resolveMediaFile(session.organizationId, ...row.storagePath.split("/"));
      if (!absolute) continue;
      let bytes: Buffer;
      try {
        bytes = await readFile(absolute);
      } catch {
        continue;
      }
      try {
        const image =
          row.mimeType === "image/jpeg"
            ? await doc.embedJpg(bytes)
            : row.mimeType === "image/png"
              ? await doc.embedPng(bytes)
              : null;
        if (image) loaded.push({ image, alt: row.altText ?? "" });
      } catch {
        continue;
      }
    }
    return loaded;
  }

  function section(title: string) {
    ensure(46);
    y -= 8;
    page.drawRectangle({ x: margin, y: y - 5, width: contentWidth, height: 1, color: LINE });
    y -= 18;
    text(title.toUpperCase(), { font: bold, size: 11, color: HEADER });
  }

  text("INVENTARIO · LUMARK PROPIEDADES", { font: bold, size: 8, color: GRAY });
  y -= 4;
  drawTitle(product.name);

  const photos = await loadImages();
  if (photos.length > 0) {
    section("Galería fotográfica");
    const columns = photos.length === 1 ? 1 : 2;
    const gap = 12;
    const columnWidth = (contentWidth - gap * (columns - 1)) / columns;
    const maxHeight = columns === 1 ? 230 : 170;
    for (let index = 0; index < photos.length; index += columns) {
      const row = photos.slice(index, index + columns);
      const scaled = row.map((photo) => {
        const scale = Math.min(columnWidth / photo.image.width, maxHeight / photo.image.height, 1);
        return { ...photo, width: photo.image.width * scale, height: photo.image.height * scale };
      });
      const rowHeight = Math.max(...scaled.map((item) => item.height)) + 10;
      ensure(rowHeight + 10);
      scaled.forEach((item, column) => {
        const x = margin + column * (columnWidth + gap) + (columnWidth - item.width) / 2;
        page.drawImage(item.image, { x, y: y - item.height, width: item.width, height: item.height });
      });
      y -= rowHeight + 10;
    }
  }

  const price = formatMoneyCents(product.price, product.currency ?? "MXN") ?? "—";
  page.drawRectangle({ x: margin, y: y - 68, width: contentWidth, height: 68, color: LIGHT });
  page.drawText("PRECIO", { x: margin + 14, y: y - 18, size: 8, font: bold, color: GRAY });
  page.drawText(safeFichaText(price), { x: margin + 14, y: y - 46, size: 18, font: bold, color: INK });
  y -= 84;

  if (product.shortDescription) {
    section("Resumen");
    wrap(product.shortDescription);
  }

  if (product.description) {
    section("Descripción");
    wrap(product.description, regular, 10.5, GRAY);
  }

  const characteristics = (product.caracteristicas ?? {}) as Record<string, unknown>;
  const entries = Object.entries(characteristics);
  if (entries.length > 0) {
    section("Características");
    entries.forEach(([key, value], index) => {
      const keyLines = wrappedLines(safeFichaText(key), bold, 10, 160);
      const valueLines = wrappedLines(safeFichaText(value), regular, 10, contentWidth - 183);
      const rowHeight = Math.max(keyLines.length, valueLines.length, 1) * 14 + 10;
      ensure(rowHeight + 4);
      if (index % 2 === 0) {
        page.drawRectangle({ x: margin, y: y - rowHeight + 5, width: contentWidth, height: rowHeight, color: LIGHT });
      }
      keyLines.forEach((line, lineIndex) => {
        page.drawText(line, { x: margin + 8, y: y - lineIndex * 14, size: 10, font: bold, color: INK });
      });
      valueLines.forEach((line, lineIndex) => {
        page.drawText(line, { x: margin + 175, y: y - lineIndex * 14, size: 10, font: regular, color: INK });
      });
      y -= rowHeight;
    });
  }

  const totalPages = doc.getPageCount();
  doc.getPages().forEach((target, index) => {
    target.drawText(
      `Generado: ${new Date().toISOString().slice(0, 10)}`,
      { x: margin, y: 30, size: 8, font: regular, color: GRAY }
    );
    target.drawText(`Página ${index + 1} de ${totalPages}`, {
      x: width - margin - 70,
      y: 30,
      size: 8,
      font: regular,
      color: GRAY,
    });
  });

  const bytes = await doc.save();
  const filename = `ficha-${fichaSlug(product.name)}.pdf`;
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${filename}"`,
      "x-content-type-options": "nosniff",
    },
  });
});
