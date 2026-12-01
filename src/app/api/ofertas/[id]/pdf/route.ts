import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { apiError, withAuth } from "@/lib/api";
import { formatMoneyCents } from "@/lib/money";
import { getPropertyOffer } from "@/server/offers/service";
import { productImageFilesForPdf } from "@/server/catalog/images";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

function safePdfText(value: string): string {
  return value.normalize("NFC").replace(/[\u{10000}-\u{10FFFF}]/gu, "").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-");
}

function drawWrapped(page: PDFPage, text: string, font: PDFFont, x: number, y: number, width: number, size: number, color = rgb(0.16, 0.19, 0.25)) {
  const words = safePdfText(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > width && line) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  lines.forEach((value, index) => page.drawText(value, { x, y: y - index * (size + 4), size, font, color }));
  return y - lines.length * (size + 4);
}

export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const offer = await getPropertyOffer(session.organizationId, id);
  if (!offer) return apiError(404, "not_found", "Oferta no encontrada.");
  const propertyImages = await productImageFilesForPdf(session.organizationId, offer.propertyId);

  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages: PDFPage[] = [];
  const width = 612;
  const height = 792;
  const margin = 48;
  const contentWidth = width - margin * 2;
  let page = pdf.addPage([width, height]);
  pages.push(page);
  let y = height - margin;

  const addPage = () => {
    page = pdf.addPage([width, height]);
    pages.push(page);
    y = height - margin;
  };
  const ensure = (needed: number) => { if (y < margin + needed) addPage(); };
  const section = (title: string) => {
    ensure(28);
    y -= 8;
    page.drawText(safePdfText(title.toUpperCase()), { x: margin, y, size: 9, font: bold, color: rgb(0.25, 0.3, 0.4) });
    y -= 20;
  };
  const line = (label: string, value: string) => {
    ensure(24);
    page.drawText(safePdfText(label), { x: margin, y, size: 10, font: bold, color: rgb(0.15, 0.18, 0.24) });
    y = drawWrapped(page, value, regular, margin + 145, y, contentWidth - 145, 10);
    y -= 6;
  };

  page.drawText("SEGUIMIENTO DE OFERTA INMOBILIARIA", { x: margin, y, size: 16, font: bold, color: rgb(0.08, 0.17, 0.38) });
  y -= 28;
  page.drawText(`Folio ${safePdfText(offer.code)}`, { x: margin, y, size: 11, font: bold, color: rgb(0.36, 0.4, 0.48) });
  page.drawText(`Generado ${new Date().toLocaleDateString("es-MX")}`, { x: width - margin - 150, y, size: 9, font: regular, color: rgb(0.42, 0.45, 0.5) });
  y -= 28;

  section("Partes y propiedad");
  line("Cliente / prospecto", `${offer.contactName} (${offer.contactType})`);
  line("Asesor", offer.advisorName ?? "Sin asesor asignado");
  line("Propiedad", offer.propertyName);
  section("Descripción de la propiedad");
  y = drawWrapped(page, offer.propertyDescription?.trim() || "Sin descripción registrada.", regular, margin, y, contentWidth, 10, rgb(0.3, 0.34, 0.41)) - 10;

  section("Fotos de la propiedad");
  const embeddedImages: PDFImage[] = [];
  for (const image of propertyImages) {
    try {
      if (image.mimeType === "image/jpeg") embeddedImages.push(await pdf.embedJpg(image.data));
      else if (image.mimeType === "image/png") embeddedImages.push(await pdf.embedPng(image.data));
    } catch {
      // Un archivo de imagen dañado no debe invalidar el PDF de seguimiento.
    }
  }
  if (embeddedImages.length === 0) {
    y = drawWrapped(page, "No hay fotos JPEG o PNG disponibles para esta propiedad.", regular, margin, y, contentWidth, 9) - 8;
  } else {
    const gap = 16;
    const slotWidth = (contentWidth - gap) / 2;
    const slotHeight = 132;
    for (let index = 0; index < embeddedImages.length; index += 1) {
      const image = embeddedImages[index]!;
      const column = index % 2;
      if (column === 0) ensure(slotHeight + 22);
      const scale = Math.min(slotWidth / image.width, slotHeight / image.height);
      const imageWidth = image.width * scale;
      const imageHeight = image.height * scale;
      const x = margin + column * (slotWidth + gap) + (slotWidth - imageWidth) / 2;
      page.drawImage(image, { x, y: y - imageHeight, width: imageWidth, height: imageHeight });
      if (column === 1 || index === embeddedImages.length - 1) y -= slotHeight + 12;
    }
  }

  section("Resumen económico");
  line("Precio publicado", formatMoneyCents(offer.askingPriceCents, offer.currency) ?? "—");
  line("Última oferta", formatMoneyCents(offer.currentAmountCents, offer.currency) ?? "—");
  line("Estado", offer.status);
  if (offer.notes) {
    section("Notas iniciales");
    y = drawWrapped(page, offer.notes, regular, margin, y, contentWidth, 10) - 8;
  }

  section("Historial cronológico de negociación");
  if (offer.events.length === 0) {
    y = drawWrapped(page, "No hay movimientos registrados.", regular, margin, y, contentWidth, 10) - 8;
  }
  for (const event of offer.events) {
    const date = new Date(event.createdAt).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
    const kind = event.kind.replaceAll("_", " ").toUpperCase();
    ensure(58);
    page.drawText(`${date} · ${safePdfText(kind)}`, { x: margin, y, size: 9, font: bold, color: rgb(0.08, 0.17, 0.38) });
    y -= 15;
    if (event.amountCents != null) {
      page.drawText(`Monto: ${formatMoneyCents(event.amountCents, offer.currency) ?? "—"}`, { x: margin, y, size: 10, font: bold, color: rgb(0.12, 0.45, 0.32) });
      y -= 15;
    }
    if (event.message) y = drawWrapped(page, event.message, regular, margin, y, contentWidth, 9) - 9;
    else y -= 6;
    page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 0.5, color: rgb(0.86, 0.88, 0.91) });
    y -= 16;
  }

  pages.forEach((pdfPage, index) => {
    pdfPage.drawText(`Documento de seguimiento · ${offer.code} · ${index + 1}/${pages.length}`, { x: margin, y: 24, size: 8, font: regular, color: rgb(0.48, 0.5, 0.54) });
  });
  const bytes = await pdf.save();
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="oferta-${offer.code}.pdf"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
});
