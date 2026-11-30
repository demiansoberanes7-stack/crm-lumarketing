import { readFile } from "node:fs/promises";
import { asc, eq } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { formatMoneyCents } from "@/lib/money";
import { resolveMediaFile } from "@/server/media-path";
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

export const GET = withAuth(async (session, _req: Request, ctx: Context) => {
  const { id } = await ctx.params;
  const product = await getCatalogProduct(session.organizationId, id);
  if (!product) return apiError(404, "not_found", "Ficha no encontrada");

  const imageRows = await getDb()
    .select({
      storagePath: schema.productImage.storagePath,
      mimeType: schema.productImage.mimeType,
      altText: schema.productImage.altText,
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
    target.drawText("Ficha de inventario", {
      x: margin,
      y: height - 46,
      size: 16,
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
    page.drawText(value, {
      x: options.x ?? margin,
      y,
      size,
      font,
      color: options.color ?? INK,
    });
    y -= size + 7;
  }

  function wrap(value: string, font = regular, size = 10.5, color = INK) {
    const clean = value.replace(/\s+/g, " ").trim();
    if (!clean) return;
    let line = "";
    for (const word of clean.split(" ")) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > contentWidth && line) {
        text(line, { font, size, color });
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) text(line, { font, size, color });
  }

  function section(title: string) {
    ensure(46);
    y -= 8;
    page.drawRectangle({ x: margin, y: y - 5, width: contentWidth, height: 1, color: LINE });
    y -= 18;
    text(title.toUpperCase(), { font: bold, size: 11, color: HEADER });
  }

  function field(label: string, value: string) {
    ensure(26);
    page.drawRectangle({ x: margin, y: y - 6, width: contentWidth, height: 24, color: LIGHT });
    page.drawText(label, { x: margin + 8, y: y + 2, size: 9.5, font: bold, color: GRAY });
    page.drawText(value.slice(0, 90), { x: margin + 175, y: y + 2, size: 10, font: regular, color: INK });
    y -= 26;
  }

  text("INVENTARIO · LUMARK PROPIEDADES", { font: bold, size: 8, color: GRAY });
  y -= 4;
  text(product.name, { font: bold, size: 20, color: INK });
  y -= 6;

  const price = formatMoneyCents(product.price, product.currency ?? "MXN") ?? "—";
  page.drawRectangle({ x: margin, y: y - 68, width: contentWidth, height: 68, color: LIGHT });
  page.drawText("PRECIO", { x: margin + 14, y: y - 18, size: 8, font: bold, color: GRAY });
  page.drawText(price, { x: margin + 14, y: y - 46, size: 18, font: bold, color: INK });
  y -= 84;

  field("Tipo", product.tipo);
  field("Estado", product.estado);
  field("Código", product.id.slice(-10).toUpperCase());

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
      ensure(28);
      if (index % 2 === 0) {
        page.drawRectangle({ x: margin, y: y - 6, width: contentWidth, height: 24, color: LIGHT });
      }
      page.drawText(key, { x: margin + 8, y: y + 2, size: 10, font: bold, color: INK });
      page.drawText(
        typeof value === "string" ? value : JSON.stringify(value),
        { x: margin + 175, y: y + 2, size: 10, font: regular, color: INK }
      );
      y -= 24;
    });
  }

  if (imageRows.length > 0) {
    section("Galería fotográfica");
    for (const row of imageRows) {
      const absolute = resolveMediaFile(session.organizationId, ...row.storagePath.split("/"));
      if (!absolute) continue;
      let bytes: Buffer;
      try {
        bytes = await readFile(absolute);
      } catch {
        continue;
      }
      let image;
      try {
        if (row.mimeType === "image/jpeg") image = await doc.embedJpg(bytes);
        else if (row.mimeType === "image/png") image = await doc.embedPng(bytes);
        else continue;
      } catch {
        continue;
      }
      const maxHeight = 230;
      const scale = Math.min(contentWidth / image.width, maxHeight / image.height, 1);
      const imageWidth = image.width * scale;
      const imageHeight = image.height * scale;
      ensure(imageHeight + 34);
      page.drawImage(image, {
        x: margin + (contentWidth - imageWidth) / 2,
        y: y - imageHeight,
        width: imageWidth,
        height: imageHeight,
      });
      y -= imageHeight + 8;
      text(row.altText || "Imagen de la ficha", { font: regular, size: 8.5, color: GRAY });
      y -= 6;
    }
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
  const filename = `ficha-${product.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`;
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${filename}"`,
      "x-content-type-options": "nosniff",
    },
  });
});
