import { withOwnRecord } from "@/server/auth/advisor-scope";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { apiError } from "@/lib/api";
import { pdfInkOn } from "@/lib/branding";
import { formatMoneyCents } from "@/lib/money";
import { getBusinessSettings } from "@/server/business-settings";
import { clean, fitText, tryLoadLogo } from "@/server/documents/pdf";
import { getBranding } from "@/server/branding";
import { getPropertyOffer } from "@/server/offers/service";
import { productImageFilesForPdf } from "@/server/catalog/images";
import { recordDiagnostic } from "@/server/diagnostics/logger";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

function safePdfText(value: string): string {
  return value.normalize("NFC")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    // Helvetica in pdf-lib uses WinAnsi. Replace unsupported symbols before
    // drawText so a single emoji or decorative glyph cannot abort the PDF.
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "?");
}

function pdfColor(hex: string) {
  return rgb(
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255
  );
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
  const headerInk = pdfInkOn(branding.pdfColors.header);
  const headerTextColor = rgb(headerInk.r / 255, headerInk.g / 255, headerInk.b / 255);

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
  const section = (title: string) => {
    ensure(28);
    y -= 8;
    page.drawRectangle({ x: margin, y: y - 1, width: 3, height: 10, color: accent });
    page.drawText(safePdfText(title.toUpperCase()), { x: margin + 10, y, size: 9, font: bold, color: rgb(0.25, 0.3, 0.4) });
    y -= 20;
  };
  const line = (label: string, value: string) => {
    ensure(24);
    page.drawText(safePdfText(label), { x: margin, y, size: 10, font: bold, color: rgb(0.15, 0.18, 0.24) });
    y = drawWrapped(page, value, regular, margin + 145, y, contentWidth - 145, 10);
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

  const brandX = logo ? margin + 184 : margin;
  const brandWidth = logo ? 132 : 300;
  if (logo) {
    const scale = Math.min(168 / logo.width, 66 / logo.height);
    const logoWidth = logo.width * scale;
    const logoHeight = logo.height * scale;
    page.drawImage(logo, {
      x: margin,
      y: headerTop - 51 + (48 - logoHeight) / 2,
      width: logoWidth,
      height: logoHeight,
    });
  }
  const fittedCompany = fitText(bold, clean(safePdfText(companyName)), 13, brandWidth);
  page.drawText(fittedCompany.text, {
    x: brandX,
    y: headerTop - 15,
    size: fittedCompany.size,
    font: bold,
    color: titleColor,
  });
  const businessLine = [business.phone, business.email].filter(Boolean).join("  ·  ");
  const detailsLine = [business.website, business.rfc ? `RFC ${business.rfc}` : ""].filter(Boolean).join("  ·  ");
  if (businessLine) {
    const fitted = fitText(regular, clean(safePdfText(businessLine)), 8, brandWidth);
    page.drawText(fitted.text, { x: brandX, y: headerTop - 30, size: fitted.size, font: regular, color: rgb(0.38, 0.42, 0.49) });
  }
  if (business.address || detailsLine) {
    const line = [business.address, detailsLine].filter(Boolean).join("  ·  ");
    const fitted = fitText(regular, clean(safePdfText(line)), 7.5, brandWidth);
    page.drawText(fitted.text, { x: brandX, y: headerTop - 43, size: fitted.size, font: regular, color: rgb(0.43, 0.47, 0.53) });
  }

  const rightEdge = width - margin;
  const rightWidth = 190;
  const drawRight = (text: string, yPosition: number, font: PDFFont, size: number, color: ReturnType<typeof rgb>) => {
    const fitted = fitText(font, clean(safePdfText(text)), size, rightWidth);
    const textWidth = font.widthOfTextAtSize(fitted.text, fitted.size);
    page.drawText(fitted.text, { x: rightEdge - textWidth, y: yPosition, size: fitted.size, font, color });
  };
  drawRight("SEGUIMIENTO DE OFERTA", headerTop - 13, bold, 11, titleColor);
  drawRight(`Folio ${offer.code}`, headerTop - 29, bold, 9, rgb(0.31, 0.35, 0.42));
  drawRight(`Emitido ${new Date().toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" })}`, headerTop - 44, regular, 8, rgb(0.43, 0.47, 0.53));
  page.drawLine({ start: { x: margin, y: headerTop - 78 }, end: { x: rightEdge, y: headerTop - 78 }, thickness: 0.8, color: accent });
  y = headerTop - 98;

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
    pdfPage.drawLine({ start: { x: margin, y: 43 }, end: { x: width - margin, y: 43 }, thickness: 0.6, color: accent });
    const footerInfo = [companyName, business.phone, business.email, business.website].filter(Boolean).join("  ·  ");
    const fittedFooter = fitText(regular, clean(safePdfText(footerInfo)), 7.5, contentWidth - 54);
    pdfPage.drawText(fittedFooter.text, { x: margin, y: 29, size: fittedFooter.size, font: regular, color: rgb(0.42, 0.45, 0.5) });
    pdfPage.drawText(`${index + 1} / ${pages.length}`, { x: width - margin - 28, y: 29, size: 8, font: bold, color: headerTextColor });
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
