import { withOwnRecord } from "@/server/auth/advisor-scope";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { apiError } from "@/lib/api";
import { formatMoneyCents } from "@/lib/money";
import { getBusinessSettings } from "@/server/business-settings";
import { clean, drawFooterInfo, fitLines, fitText, tryLoadLogo, wrapParagraphs, textWidth } from "@/server/documents/pdf";
import { getBranding } from "@/server/branding";
import { getPropertyOffer } from "@/server/offers/service";
import { productImageFilesForPdf } from "@/server/catalog/images";
import { recordDiagnostic } from "@/server/diagnostics/logger";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

function pdfColor(hex: string) {
  return rgb(
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255
  );
}

export const GET = withOwnRecord("offer", "Oferta no encontrada.", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  try {
    const offer = await getPropertyOffer(session.organizationId, id);
    if (!offer) return apiError(404, "not_found", "Oferta no encontrada.");
    const [business, branding, propertyImages] = await Promise.all([
      getBusinessSettings(session.organizationId),
      getBranding(session.organizationId),
      productImageFilesForPdf(session.organizationId, offer.propertyId),
    ]);
  const companyName = business.companyName || branding.name;
  const accent = pdfColor(branding.pdfColors.accent);
  const titleColor = pdfColor(branding.pdfColors.header);

  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle(`Seguimiento de oferta ${offer.code}`);
  pdf.setAuthor(companyName);
  pdf.setSubject(`Negociación de ${offer.propertyName}`);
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
  // Escribe renglón por renglón y salta de hoja cuando hace falta: una
  // descripción larga ya no se imprime encima del pie ni fuera de la página.
  const flow = (text: string, size: number, color = rgb(0.16, 0.19, 0.25), x = margin, maxWidth = contentWidth) => {
    for (const value of wrapParagraphs(text, regular, size, maxWidth)) {
      ensure(size + 4);
      page.drawText(value, { x, y, size, font: regular, color });
      y -= size + 4;
    }
  };
  const section = (title: string) => {
    ensure(60);
    y -= 8;
    page.drawRectangle({ x: margin, y: y - 1, width: 3, height: 10, color: accent });
    page.drawText(clean(title.toUpperCase()), { x: margin + 10, y, size: 9, font: bold, color: rgb(0.25, 0.3, 0.4) });
    y -= 20;
  };
  const line = (label: string, value: string) => {
    ensure(24);
    page.drawText(clean(label), { x: margin, y, size: 10, font: bold, color: rgb(0.15, 0.18, 0.24) });
    flow(value || "—", 10, undefined, margin + 145, contentWidth - 145);
    y -= 6;
  };

  const headerTop = height - margin;
  page.drawRectangle({ x: margin, y: height - 18, width: contentWidth, height: 3, color: accent });

  const logoData = await tryLoadLogo(business.logoUrl, session.organizationId);
  let logo: PDFImage | null = null;
  if (logoData?.mime === "image/png") {
    try { logo = await pdf.embedPng(logoData.data); } catch { /* PDF conserva su membrete textual si el logo está dañado. */ }
  } else if (logoData?.mime === "image/jpeg" || logoData?.mime === "image/jpg") {
    try { logo = await pdf.embedJpg(logoData.data); } catch { /* PDF conserva su membrete textual si el logo está dañado. */ }
  }

  let logoBottom = headerTop;
  const brandX = logo ? margin + 184 : margin;
  const brandWidth = logo ? 132 : 300;
  if (logo) {
    const scale = Math.min(168 / logo.width, 96 / logo.height);
    const logoWidth = logo.width * scale;
    const logoHeight = logo.height * scale;
    logoBottom = headerTop + 4 - logoHeight;
    page.drawImage(logo, {
      x: margin,
      y: headerTop + 4 - logoHeight,
      width: logoWidth,
      height: logoHeight,
    });
  }
  // Membrete: cada bloque usa los renglones que necesita y empuja al siguiente.
  let brandY = headerTop - 15;
  const brandBlock = (text: string, font: PDFFont, size: number, minSize: number, maxLines: number, color: ReturnType<typeof rgb>) => {
    const fitted = fitLines(font, text, size, brandWidth, maxLines, minSize);
    for (const value of fitted.lines) {
      page.drawText(value, { x: brandX, y: brandY, size: fitted.size, font, color });
      brandY -= fitted.size + 2;
    }
    brandY -= 2;
  };
  brandBlock(companyName, bold, 13, 9, 3, titleColor);
  const businessLine = [business.phone, business.email].filter(Boolean).join("  ·  ");
  const detailsLine = [business.address, business.website, business.rfc ? `RFC ${business.rfc}` : ""].filter(Boolean).join("  ·  ");
  if (businessLine) brandBlock(businessLine, regular, 8, 6.5, 2, rgb(0.38, 0.42, 0.49));
  if (detailsLine) brandBlock(detailsLine, regular, 7.5, 6, 5, rgb(0.43, 0.47, 0.53));

  const rightEdge = width - margin;
  const rightWidth = 190;
  const drawRight = (text: string, yPosition: number, font: PDFFont, size: number, color: ReturnType<typeof rgb>) => {
    const fitted = fitText(font, clean(text), size, rightWidth);
    const printedWidth = textWidth(font, fitted.text, fitted.size);
    page.drawText(fitted.text, { x: rightEdge - printedWidth, y: yPosition, size: fitted.size, font, color });
  };
  drawRight("SEGUIMIENTO DE OFERTA", headerTop - 13, bold, 11, titleColor);
  drawRight(`Folio ${offer.code}`, headerTop - 29, bold, 9, rgb(0.31, 0.35, 0.42));
  drawRight(`Emitido ${new Date().toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" })}`, headerTop - 44, regular, 8, rgb(0.43, 0.47, 0.53));
  const ruleY = Math.min(headerTop - 78, brandY - 2, logoBottom - 10);
  page.drawLine({ start: { x: margin, y: ruleY }, end: { x: rightEdge, y: ruleY }, thickness: 0.8, color: accent });
  y = ruleY - 20;

  section("Partes y propiedad");
  line("Contacto", `${offer.contactName} (${business.contactTypeLabels[offer.contactType]})`);
  line("Asesor", offer.advisorName ?? "Sin asesor asignado");
  line("Propiedad", offer.propertyName);
  section("Descripción de la propiedad");
  flow(offer.propertyDescription?.trim() || "Sin descripción registrada.", 10, rgb(0.3, 0.34, 0.41));
    y -= 10;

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
    flow("No hay fotos JPEG o PNG disponibles para esta propiedad.", 9);
    y -= 8;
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
    flow(offer.notes, 10);
    y -= 8;
  }

  section("Historial cronológico de negociación");
  if (offer.events.length === 0) {
    flow("No hay movimientos registrados.", 10);
    y -= 8;
  }
  for (const event of offer.events) {
    const date = new Date(event.createdAt).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
    const kind = event.kind.replaceAll("_", " ").toUpperCase();
    ensure(58);
    page.drawText(clean(`${date} · ${kind}`), { x: margin, y, size: 9, font: bold, color: rgb(0.08, 0.17, 0.38) });
    y -= 15;
    if (event.amountCents != null) {
      page.drawText(`Monto: ${formatMoneyCents(event.amountCents, offer.currency) ?? "—"}`, { x: margin, y, size: 10, font: bold, color: rgb(0.12, 0.45, 0.32) });
      y -= 15;
    }
    if (event.message) flow(event.message, 9);
    y -= event.message ? 9 : 6;
    page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 0.5, color: rgb(0.86, 0.88, 0.91) });
    y -= 16;
  }

  pages.forEach((pdfPage, index) => {
    pdfPage.drawLine({ start: { x: margin, y: 43 }, end: { x: width - margin, y: 43 }, thickness: 0.6, color: accent });
    const footerInfo = [companyName, business.phone, business.email, business.website].filter(Boolean).join("  ·  ");
    drawFooterInfo(pdfPage, regular, footerInfo, { x: margin, y: 29, maxWidth: contentWidth - 54, size: 7.5, color: rgb(0.42, 0.45, 0.5) });
    pdfPage.drawText(`${index + 1} / ${pages.length}`, { x: width - margin - 28, y: 29, size: 8, font: bold, color: rgb(0.42, 0.45, 0.5) });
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
  } catch (error) {
    await recordDiagnostic({
      organizationId: session.organizationId,
      source: "offers",
      code: "api_failed",
      severity: "error",
      error,
      metadata: { operation: "download-offer-pdf" },
    });
    return apiError(500, "offer_pdf_failed", "No se pudo generar el PDF de la oferta. Intenta de nuevo.");
  }
});
