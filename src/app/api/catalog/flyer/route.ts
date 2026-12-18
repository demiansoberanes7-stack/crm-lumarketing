import { readFile } from "node:fs/promises";
import { asc, inArray } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from "pdf-lib";
import QRCode from "qrcode";
import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { advisorPortalPath } from "@/lib/advisor-portal";
import { safeFichaText } from "@/lib/catalog/ficha-text";
import { propertySpecs } from "@/lib/catalog/property-specs";
import { flyerSheetCell, FLYER_SHEET } from "@/lib/catalog/flyer-sheet-layout";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { formatMoneyCents } from "@/lib/money";
import { resolveMediaFile } from "@/server/media-path";
import { getCatalogProduct } from "@/server/catalog/service";
import { getAdvisorPortal } from "@/server/advisor-portal/service";
import { ensureAdvisorPortalSchema } from "@/server/advisor-portal/schema";
import { getBusinessSettings } from "@/server/business-settings";
import { listProjectMembers } from "@/server/projects/members";
import { normalizeFichaDesign } from "@/lib/business-settings";
import { getBranding } from "@/server/branding";
import { clean, fitText, pdfResponse, svgToPng, wrapText } from "@/server/documents/pdf";
import { flyerSpecIconSvg } from "@/server/documents/flyer-icons";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  items: z.array(z.object({
    productId: z.string().min(1).max(255),
    title: z.string().trim().min(1).max(120),
    number: z.string().trim().max(80),
    description: z.string().trim().max(1000),
  })).length(4),
});

const PAGE_W = FLYER_SHEET.width;
const PAGE_H = FLYER_SHEET.height;
const MARGIN = 34;
const CONTENT_W = PAGE_W - MARGIN * 2;
const WHITE = rgb(1, 1, 1);
type FlyerItem = z.infer<typeof requestSchema>["items"][number] & {
  product: NonNullable<Awaited<ReturnType<typeof getCatalogProduct>>>;
};

function color(value: string) {
  const hex = value.replace("#", "");
  return rgb(parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255);
}

function roundedRect(page: PDFPage, x: number, y: number, width: number, height: number, radius: number, fill: ReturnType<typeof rgb>) {
  const r = Math.min(radius, height / 2, width / 2);
  page.drawRectangle({ x: x + r, y, width: width - 2 * r, height, color: fill });
  page.drawRectangle({ x, y: y + r, width, height: height - 2 * r, color: fill });
  for (const cx of [x + r, x + width - r]) {
    for (const cy of [y + r, y + height - r]) page.drawCircle({ x: cx, y: cy, size: r, color: fill });
  }
}

function drawCentered(page: PDFPage, font: PDFFont, text: string, size: number, y: number, fill: ReturnType<typeof rgb>) {
  const fitted = fitText(font, clean(text), size, CONTENT_W, 7);
  const width = font.widthOfTextAtSize(fitted.text, fitted.size);
  page.drawText(fitted.text, { x: (PAGE_W - width) / 2, y, size: fitted.size, font, color: fill });
  return fitted;
}

async function drawSpecCard(
  doc: PDFDocument,
  page: PDFPage,
  item: FlyerItem,
  design: ReturnType<typeof normalizeFichaDesign>,
  y: number,
  regular: PDFFont,
  bold: PDFFont,
) {
  const height = 90;
  const fill = color(design.backgroundColor);
  const labelColor = color(design.labelColor);
  const ink = color(design.textColor);
  roundedRect(page, MARGIN + 6, y, CONTENT_W - 12, height, 22, fill);
  const specs = propertySpecs(item.product.caracteristicas, design);
  const columnWidth = (CONTENT_W - 12) / specs.length;
  for (let index = 0; index < specs.length; index += 1) {
    const spec = specs[index]!;
    const left = MARGIN + 6 + index * columnWidth;
    const centerX = left + columnWidth / 2;
    if (index > 0) page.drawLine({ start: { x: left, y: y + 12 }, end: { x: left, y: y + height - 12 }, color: rgb(.87, .88, .9), thickness: .7 });
    const svg = flyerSpecIconSvg(spec.key, design.labelColor);
    const iconBytes = await svgToPng(new TextEncoder().encode(svg));
    if (iconBytes) {
      try {
        const icon = await doc.embedPng(iconBytes);
        page.drawImage(icon, { x: centerX - 10, y: y + 60, width: 20, height: 20 });
      } catch { /* El dato textual de la especificación sigue visible si el icono falla. */ }
    }
    const label = fitText(regular, clean(spec.label), 12, columnWidth - 8, 8);
    const labelWidth = regular.widthOfTextAtSize(label.text, label.size);
    page.drawText(label.text, { x: centerX - labelWidth / 2, y: y + 38, size: label.size, font: regular, color: labelColor });
    const value = fitText(bold, clean(safeFichaText(spec.value)), 15, columnWidth - 10, 9);
    const valueWidth = bold.widthOfTextAtSize(value.text, value.size);
    page.drawText(value.text, { x: centerX - valueWidth / 2, y: y + 14, size: value.size, font: bold, color: ink });
  }
  return height;
}

async function createFlyerPdf(
  item: FlyerItem,
  context: {
    organizationId: string;
    instanceName: string;
    business: Awaited<ReturnType<typeof getBusinessSettings>>;
    design: ReturnType<typeof normalizeFichaDesign>;
    advisor: Awaited<ReturnType<typeof listProjectMembers>>[number] | undefined;
    imageRows: Array<typeof schema.productImage.$inferSelect>;
    origin: string;
  }
): Promise<Uint8Array> {
  const { organizationId, instanceName, business, design, advisor, imageRows, origin } = context;
  const product = item.product;
  const doc = await PDFDocument.create();
  doc.setTitle(`Volante · ${item.title}`);
  doc.setAuthor(instanceName);
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const header = color(design.headerColor);
  const accent = color(design.primaryColor);
  const ink = color(design.textColor);
  const muted = color(design.labelColor);
  const pale = color(design.backgroundColor);

  const instanceTitle = fitText(bold, clean(safeFichaText(instanceName)), 28, CONTENT_W, 16);
  const instanceWidth = bold.widthOfTextAtSize(instanceTitle.text, instanceTitle.size);
  page.drawText(instanceTitle.text, { x: (PAGE_W - instanceWidth) / 2, y: PAGE_H - 70, size: instanceTitle.size, font: bold, color: header });

  const badgeText = fitText(bold, clean(safeFichaText(design.flyerTagline)), 16, CONTENT_W - 34, 10);
  const badgeWidth = Math.min(CONTENT_W - 12, bold.widthOfTextAtSize(badgeText.text, badgeText.size) + 28);
  const badgeHeight = 34;
  const badgeX = (PAGE_W - badgeWidth) / 2;
  const badgeY = PAGE_H - 115;
  roundedRect(page, badgeX, badgeY, badgeWidth, badgeHeight, 6, accent);
  page.drawText(badgeText.text, { x: (PAGE_W - bold.widthOfTextAtSize(badgeText.text, badgeText.size)) / 2, y: badgeY + 9, size: badgeText.size, font: bold, color: WHITE });

  const photoRows = design.showPhotos ? imageRows.filter((image) => image.productId === product.id).slice(0, 2) : [];
  const photoTop = PAGE_H - 151;
  const photoHeight = 250;
  const photoGap = 12;
  const photoWidth = (CONTENT_W - photoGap) / 2;
  const flyerImages: Array<Awaited<ReturnType<typeof doc.embedPng>>> = [];
  for (const row of photoRows) {
    const imageWidth = row.fichaWidth ?? row.width;
    const imageHeight = row.fichaHeight ?? row.height;
    const pixelCount = imageWidth && imageHeight ? imageWidth * imageHeight : null;
    if ((imageWidth ?? 0) > 6000 || (imageHeight ?? 0) > 6000 || (pixelCount ?? 0) > 24_000_000) continue;
    const mediaPath = resolveMediaFile(organizationId, ...(row.fichaStoragePath ?? row.storagePath).split("/"));
    if (!mediaPath) continue;
    try {
      const bytes = await readFile(mediaPath);
      const mime = row.fichaMimeType ?? row.mimeType;
      const image = mime === "image/png" ? await doc.embedPng(bytes) : mime === "image/jpeg" ? await doc.embedJpg(bytes) : null;
      if (image) flyerImages.push(image);
    } catch { /* Una imagen ilegible se omite sin interrumpir la hoja. */ }
  }
  for (let index = 0; index < flyerImages.length; index += 1) {
    const image = flyerImages[index]!;
    const single = flyerImages.length === 1;
    const boxWidth = single ? CONTENT_W : photoWidth;
    const boxX = single ? MARGIN : MARGIN + index * (photoWidth + photoGap);
    const scale = Math.min(boxWidth / image.width, photoHeight / image.height, 1);
    const width = image.width * scale;
    const height = image.height * scale;
    page.drawRectangle({ x: boxX, y: photoTop - photoHeight, width: boxWidth, height: photoHeight, color: pale });
    page.drawImage(image, { x: boxX + (boxWidth - width) / 2, y: photoTop - photoHeight + (photoHeight - height) / 2, width, height });
  }

  const titleY = photoTop - photoHeight - 37;
  drawCentered(page, bold, safeFichaText(item.title), 19, titleY, ink);
  drawCentered(page, regular, `CÓDIGO ${item.number || "—"}`, 11, titleY - 22, muted);

  const statsY = titleY - 117;
  await drawSpecCard(doc, page, item, design, statsY, regular, bold);
  const description = item.description || product.shortDescription || product.description || "";
  const descriptionLines = wrapText(clean(safeFichaText(description)), regular, 12, CONTENT_W).slice(0, 4);
  let descriptionY = statsY - 25;
  for (const line of descriptionLines) {
    page.drawText(line, { x: MARGIN, y: descriptionY, size: 12, font: regular, color: ink });
    descriptionY -= 15;
  }
  const footerY = 105;
  page.drawText("Equipo comercial", { x: MARGIN, y: footerY + 36, size: 13, font: bold, color: accent });
  const advisorName = advisor?.name || advisor?.email || "Equipo comercial";
  const fittedAdvisorName = fitText(bold, clean(safeFichaText(advisorName)), 16, 235, 10);
  page.drawText(fittedAdvisorName.text, { x: MARGIN, y: footerY + 15, size: fittedAdvisorName.size, font: bold, color: ink });
  if (advisor?.email) page.drawText(fitText(regular, clean(safeFichaText(advisor.email)), 10, 235, 6).text, { x: MARGIN, y: footerY + 1, size: 10, font: regular, color: muted });
  const advisorPortal = item.product.assignedUserId ? await getAdvisorPortal(organizationId, item.product.assignedUserId) : null;
  const contactNumber = advisorPortal?.whatsappNumber || business.phone;
  if (contactNumber) page.drawText(fitText(regular, clean(safeFichaText(contactNumber)), 10, 235, 6).text, { x: MARGIN, y: footerY - 14, size: 10, font: regular, color: muted });

  if (design.showPrice) {
    const priceX = 352;
    const priceY = footerY - 18;
    const priceW = PAGE_W - MARGIN - priceX;
    page.drawRectangle({ x: priceX, y: priceY, width: priceW, height: 78, color: pale });
    page.drawText("PRECIO", { x: priceX + 16, y: priceY + 54, size: 12, font: bold, color: muted });
    const price = fitText(bold, clean(formatMoneyCents(product.price, product.currency ?? "MXN") ?? "Consultar"), 21, priceW - 28, 10);
    page.drawText(price.text, { x: priceX + 16, y: priceY + 25, size: price.size, font: bold, color: ink });
  }

  if (advisorPortal?.enabled) {
    try {
      const publicUrl = `${origin}${advisorPortalPath(organizationId, advisorPortal.slug)}`;
      const qr = await doc.embedPng(await QRCode.toBuffer(publicUrl, { type: "png", width: 160, margin: 1 }));
      page.drawImage(qr, { x: 280, y: footerY - 5, width: 64, height: 64 });
      page.drawText("Catálogo", { x: 280, y: footerY - 15, size: 6, font: regular, color: muted });
    } catch { /* El flyer queda utilizable aunque no se pueda renderizar el QR. */ }
  }

  return doc.save();
}

export const POST = withPermission("catalog:access", async (session, req: Request) => {
  await ensureAdvisorPortalSchema();
  const parsed = await parseBody(req, requestSchema);
  if (!parsed.ok) return parsed.response;
  const items: FlyerItem[] = [];
  for (const item of parsed.data.items) {
    const product = await getCatalogProduct(session.organizationId, item.productId);
    if (!product) return Response.json({ error: { code: "not_found", message: "Uno de los productos ya no está disponible." } }, { status: 404 });
    items.push({ ...item, product });
  }

  const business = await getBusinessSettings(session.organizationId);
  const design = normalizeFichaDesign(business.fichaDesign);
  const branding = await getBranding(session.organizationId);
  const instanceName = branding.name || business.companyName || "Catálogo comercial";
  const productIds = items.map((item) => item.product.id);
  const [members, imageRows] = await Promise.all([
    listProjectMembers(session.organizationId),
    getDb().select().from(schema.productImage)
      .where(scoped(schema.productImage.organizationId, session.organizationId, inArray(schema.productImage.productId, productIds)))
      .orderBy(asc(schema.productImage.productId), asc(schema.productImage.position), asc(schema.productImage.createdAt)),
  ]);
  const origin = new URL(process.env.APP_BASE_URL ?? new URL(req.url).origin).origin;
  const sheet = await PDFDocument.create();
  sheet.setTitle("Volantes publicitarios — hoja 4 en 1");
  sheet.setAuthor(instanceName);
  const sheetPage = sheet.addPage([PAGE_W, PAGE_H]);
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    const advisor = members.find((member) => member.userId === item.product.assignedUserId);
    const flyerBytes = await createFlyerPdf(item, {
      organizationId: session.organizationId,
      instanceName,
      business,
      design,
      advisor,
      imageRows,
      origin,
    });
    const [embeddedPage] = await sheet.embedPdf(flyerBytes, [0]);
    if (!embeddedPage) continue;
    const cell = flyerSheetCell(index);
    sheetPage.drawPage(embeddedPage, cell);
  }

  // Thin center guides mark the four cut cells while preserving printer margins.
  const guide = rgb(.83, .84, .86);
  sheetPage.drawLine({ start: { x: PAGE_W / 2, y: FLYER_SHEET.margin }, end: { x: PAGE_W / 2, y: PAGE_H - FLYER_SHEET.margin }, color: guide, thickness: .35, dashArray: [3, 3] });
  sheetPage.drawLine({ start: { x: FLYER_SHEET.margin, y: PAGE_H / 2 }, end: { x: PAGE_W - FLYER_SHEET.margin, y: PAGE_H / 2 }, color: guide, thickness: .35, dashArray: [3, 3] });
  return pdfResponse(await sheet.save(), "volantes-4-en-1.pdf", true);
});
