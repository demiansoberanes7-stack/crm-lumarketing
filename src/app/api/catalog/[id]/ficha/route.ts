import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { apiError, withAuth } from "@/lib/api";
import { formatMoneyCents } from "@/lib/money";
import { listProductImages } from "@/server/catalog/images";
import { getCatalogProduct } from "@/server/catalog/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = withAuth(async (session, _req: Request, ctx: Context) => {
  const { id } = await ctx.params;
  const product = await getCatalogProduct(session.organizationId, id);
  if (!product) return apiError(404, "not_found", "Ficha no encontrada");

  const images = await listProductImages(session.organizationId, id);
  const doc = await PDFDocument.create();
  doc.setTitle(`Ficha · ${product.name}`);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595, 842]);
  const dark = rgb(0.13, 0.13, 0.13);
  const gray = rgb(0.45, 0.45, 0.45);

  let y = 800;
  const write = (text: string, font = regular, size = 11, color = dark) => {
    page.drawText(text.slice(0, 110), { x: 48, y, size, font, color });
    y -= size + 10;
  };

  write("FICHA DE INVENTARIO", bold, 18);
  y -= 6;
  write(product.name, bold, 14);
  write(`Tipo: ${product.tipo}   Estado: ${product.estado}`);
  write(`Precio: ${formatMoneyCents(product.price, product.currency ?? "MXN")}`);
  write(`Fotos: ${images.length}`);
  if (product.shortDescription) {
    y -= 8;
    write("Descripcion corta", bold, 12);
    write(product.shortDescription);
  }
  if (product.description) {
    y -= 8;
    write("Descripcion", bold, 12);
    for (const part of product.description.split("\n")) write(part, regular, 11, gray);
  }
  const characteristics = product.caracteristicas as Record<string, unknown> | null;
  if (characteristics && Object.keys(characteristics).length > 0) {
    y -= 8;
    write("Caracteristicas", bold, 12);
    for (const [key, value] of Object.entries(characteristics)) {
      write(`${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
    }
  }
  y -= 8;
  write(`Generado: ${new Date().toISOString().slice(0, 10)}`, regular, 9, gray);

  const bytes = await doc.save();
  const filename = `ficha-${product.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`;
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${filename}"`,
    },
  });
});
