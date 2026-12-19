import { readFile } from "node:fs/promises";
import { asc, inArray } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from "pdf-lib";
import QRCode from "qrcode";
import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { advisorPortalPath } from "@/lib/advisor-portal";
import { safeFichaText } from "@/lib/catalog/ficha-text";
import { propertySpecs } from "@/lib/catalog/property-specs";
import { fillFlyerSheet, flyerSheetCell, FLYER_SHEET } from "@/lib/catalog/flyer-sheet-layout";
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
import { flyerContactIconSvg, flyerSpecIconSvg, type FlyerContactIconKey } from "@/server/documents/flyer-icons";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  items: z.array(z.object({
    productId: z.string().min(1).max(255),
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000),
    advisorUserId: z.string().min(1).max(255).nullable().optional(),
    advisorName: z.string().trim().max(120).optional(),
    advisorEmail: z.string().trim().max(254).optional(),
    advisorPhone: z.string().trim().max(40).optional(),
    photoIds: z.array(z.string().min(1).max(255)).max(2).refine((ids) => new Set(ids).size === ids.length).optional(),
  })).min(1).max(4),
  flyerTagline: z.string().trim().max(120).optional(),
});

const PAGE_W = FLYER_SHEET.width;
const PAGE_H = FLYER_SHEET.height;
const FLYER_W = (PAGE_W - FLYER_SHEET.margin * 2 - FLYER_SHEET.gutter) / 2;
const FLYER_H = (PAGE_H - FLYER_SHEET.margin * 2 - FLYER_SHEET.gutter) / 2;
const MARGIN = 15;
const CONTENT_W = FLYER_W - MARGIN * 2;
const WHITE = rgb(1, 1, 1);
type FlyerItem = z.infer<typeof requestSchema>["items"][number] & {
  product: NonNullable<Awaited<ReturnType<typeof getCatalogProduct>>>;
};

function roundedRect(page: PDFPage, x: number, y: number, width: number, height: number, radius: number, fill: ReturnType<typeof rgb>, borderColor?: ReturnType<typeof rgb>, borderWidth = 0) {
  const r = Math.min(radius, height / 2, width / 2);
  const path = `M ${r},0 L ${width - r},0 Q ${width},0 ${width},${r} L ${width},${height - r} Q ${width},${height} ${width - r},${height} L ${r},${height} Q 0,${height} 0,${height - r} L 0,${r} Q 0,0 ${r},0 Z`;
  // drawSvgPath flips the SVG Y axis; place its origin at the shape's top edge.
  page.drawSvgPath(path, { x, y: y + height, color: fill, ...(borderColor ? { borderColor, borderWidth } : {}) });
}

async function drawContactIcon(doc: PDFDocument, page: PDFPage, key: FlyerContactIconKey, x: number, y: number, fill: string) {
  const bytes = await svgToPng(new TextEncoder().encode(flyerContactIconSvg(key, fill)));
  if (!bytes) return;
  try {
    const icon = await doc.embedPng(bytes);
    page.drawImage(icon, { x, y, width: 7, height: 7 });
  } catch { /* El contacto textual se mantiene aunque falle el icono. */ }
}

function color(value: string) {
  const hex = value.replace("#", "");
  return rgb(parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255);
}

function drawCentered(page: PDFPage, font: PDFFont, text: string, size: number, y: number, fill: ReturnType<typeof rgb>) {
  const fitted = fitText(font, clean(text), size, CONTENT_W, 7);
  const width = font.widthOfTextAtSize(fitted.text, fitted.size);
  page.drawText(fitted.text, { x: (FLYER_W - width) / 2, y, size: fitted.size, font, color: fill });
  return fitted;
}

function flyerHeadingLocation(item: FlyerItem) {
  const title = safeFichaText(item.title).trim();
  const separator = title.indexOf("|");
  const propertyLocation = Object.entries(item.product.caracteristicas ?? {}).find(([key]) =>
    ["ubicación", "ubicacion", "location", "dirección", "direccion", "address", "ciudad"].includes(key.trim().toLowerCase())
  )?.[1];
  return {
    title: separator >= 0 ? title.slice(0, separator).trim() : title,
    location: separator >= 0 ? title.slice(separator + 1).trim() : safeFichaText(propertyLocation ?? "").trim(),
  };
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
  const height = 54;
  const labelColor = color(design.labelColor);
  const ink = color(design.textColor);
  const divider = rgb(.84, .86, .89);
  roundedRect(page, MARGIN, y, CONTENT_W, height, 15, WHITE, divider, .6);
  const specs = propertySpecs(item.product.caracteristicas, design);
  const columnWidth = CONTENT_W / specs.length;
  for (let index = 0; index < specs.length; index += 1) {
    const spec = specs[index]!;
    const left = MARGIN + index * columnWidth;
    const centerX = left + columnWidth / 2;
    if (index > 0) page.drawLine({ start: { x: left, y: y + 8 }, end: { x: left, y: y + height - 8 }, color: divider, thickness: .5 });
    const svg = flyerSpecIconSvg(spec.key, design.labelColor);
    const iconBytes = await svgToPng(new TextEncoder().encode(svg));
    if (iconBytes) {
      try {
        const icon = await doc.embedPng(iconBytes);
        page.drawImage(icon, { x: centerX - 6, y: y + 36, width: 12, height: 12 });
      } catch { /* El dato textual de la especificación sigue visible si el icono falla. */ }
    }
    const label = fitText(regular, clean(spec.label), 7.5, columnWidth - 4, 6);
    const labelWidth = regular.widthOfTextAtSize(label.text, label.size);
    page.drawText(label.text, { x: centerX - labelWidth / 2, y: y + 21, size: label.size, font: regular, color: labelColor });
    const value = fitText(bold, clean(safeFichaText(spec.value)), 9, columnWidth - 4, 7);
    const valueWidth = bold.widthOfTextAtSize(value.text, value.size);
    page.drawText(value.text, { x: centerX - valueWidth / 2, y: y + 7, size: value.size, font: bold, color: ink });
  }
  return height;
}

async function createFlyerPdf(
  item: FlyerItem,
  context: {
    organizationId: string;
    instanceName: string;
    design: ReturnType<typeof normalizeFichaDesign>;
    imageRows: Array<typeof schema.productImage.$inferSelect>;
    origin: string;
    advisorName: string;
    advisorEmail: string;
    advisorPhone: string;
    advisorPortal: Awaited<ReturnType<typeof getAdvisorPortal>>;
  }
): Promise<Uint8Array> {
  const { organizationId, instanceName, design, imageRows, origin, advisorName, advisorEmail, advisorPhone, advisorPortal } = context;
  const product = item.product;
  const doc = await PDFDocument.create();
  doc.setTitle(`Volante · ${item.title}`);
  doc.setAuthor(instanceName);
  const page = doc.addPage([FLYER_W, FLYER_H]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const header = color(design.headerColor);
  const accent = color(design.primaryColor);
  const ink = color(design.textColor);
  const muted = color(design.labelColor);

  const instanceTitle = fitText(bold, clean(safeFichaText(instanceName)), 15, CONTENT_W, 10);
  const instanceWidth = bold.widthOfTextAtSize(instanceTitle.text, instanceTitle.size);
  page.drawText(instanceTitle.text, { x: (FLYER_W - instanceWidth) / 2, y: FLYER_H - 22, size: instanceTitle.size, font: bold, color: header });

  const badgeText = fitText(bold, clean(safeFichaText(design.flyerTagline)), 9, CONTENT_W - 14, 6);
  const badgeWidth = Math.min(CONTENT_W, bold.widthOfTextAtSize(badgeText.text, badgeText.size) + 18);
  const badgeHeight = 19;
  const badgeX = (FLYER_W - badgeWidth) / 2;
  const badgeY = FLYER_H - 48;
  roundedRect(page, badgeX, badgeY, badgeWidth, badgeHeight, 10, WHITE, accent, .8);
  page.drawText(badgeText.text, { x: (FLYER_W - bold.widthOfTextAtSize(badgeText.text, badgeText.size)) / 2, y: badgeY + 6, size: badgeText.size, font: bold, color: accent });

  const productImages = imageRows.filter((image) => image.productId === product.id);
  const photoRows = design.showPhotos
    ? item.photoIds === undefined
      ? productImages.slice(0, 2)
      : item.photoIds.map((id) => productImages.find((image) => image.id === id)).filter((image): image is typeof productImages[number] => Boolean(image))
    : [];
  const photoTop = FLYER_H - 56;
  const photoHeight = 110;
  const photoGap = 6;
  const photoWidth = (CONTENT_W - photoGap) / 2;
  const flyerPhotos: Array<{ bytes: Uint8Array; mime: "image/png" | "image/jpeg" }> = [];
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
      if (mime === "image/png" || mime === "image/jpeg") flyerPhotos.push({ bytes, mime });
    } catch { /* Una imagen ilegible se omite sin interrumpir la hoja. */ }
  }
  for (let index = 0; index < flyerPhotos.length; index += 1) {
    const photo = flyerPhotos[index]!;
    const single = flyerPhotos.length === 1;
    const boxWidth = single ? CONTENT_W : photoWidth;
    const boxX = single ? MARGIN : MARGIN + index * (photoWidth + photoGap);
    const rasterWidth = 720;
    const rasterHeight = Math.max(1, Math.round(rasterWidth * photoHeight / boxWidth));
    const encoded = Buffer.from(photo.bytes).toString("base64");
    const cropSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${rasterWidth}" height="${rasterHeight}" viewBox="0 0 ${rasterWidth} ${rasterHeight}"><image href="data:${photo.mime};base64,${encoded}" x="0" y="0" width="${rasterWidth}" height="${rasterHeight}" preserveAspectRatio="xMidYMid slice"/></svg>`;
    const croppedPng = single ? null : await svgToPng(new TextEncoder().encode(cropSvg));
    const image = croppedPng
      ? await doc.embedPng(croppedPng)
      : photo.mime === "image/png" ? await doc.embedPng(photo.bytes) : await doc.embedJpg(photo.bytes);
    page.drawRectangle({ x: boxX, y: photoTop - photoHeight, width: boxWidth, height: photoHeight, color: WHITE });
    if (croppedPng) {
      page.drawImage(image, { x: boxX, y: photoTop - photoHeight, width: boxWidth, height: photoHeight });
    } else {
      const scale = Math.min(boxWidth / image.width, photoHeight / image.height, 1);
      const width = image.width * scale;
      const height = image.height * scale;
      page.drawImage(image, { x: boxX + (boxWidth - width) / 2, y: photoTop - photoHeight + (photoHeight - height) / 2, width, height });
    }
  }
  if (!flyerPhotos.length && design.showPhotos) {
    roundedRect(page, MARGIN, photoTop - photoHeight, CONTENT_W, photoHeight, 12, WHITE, rgb(.84, .86, .89), .6);
    const placeholder = fitText(regular, "Sin fotografías seleccionadas", 8, CONTENT_W - 16, 6);
    const placeholderWidth = regular.widthOfTextAtSize(placeholder.text, placeholder.size);
    page.drawText(placeholder.text, { x: (FLYER_W - placeholderWidth) / 2, y: photoTop - photoHeight / 2, size: placeholder.size, font: regular, color: muted });
  }

  const { title, location } = flyerHeadingLocation(item);
  const titleY = photoTop - photoHeight - 17;
  const titleLines = wrapText(clean(title), bold, 11, CONTENT_W).slice(0, 2);
  titleLines.forEach((line, index) => drawCentered(page, bold, line, 11, titleY - index * 12, ink));
  const locationY = titleY - titleLines.length * 12 - 2;
  if (location) drawCentered(page, regular, location, 8.25, locationY, muted);

  const priceText = fitText(bold, clean(`PRECIO · ${formatMoneyCents(product.price, product.currency ?? "MXN") ?? "Consultar"}`), 10, CONTENT_W - 16, 7);
  const priceWidth = Math.min(CONTENT_W, bold.widthOfTextAtSize(priceText.text, priceText.size) + 18);
  const priceHeight = 21;
  const priceX = (FLYER_W - priceWidth) / 2;
  const priceY = locationY - 25;
  if (design.showPrice) {
    roundedRect(page, priceX, priceY, priceWidth, priceHeight, 11, WHITE, accent, .8);
    page.drawText(priceText.text, { x: (FLYER_W - bold.widthOfTextAtSize(priceText.text, priceText.size)) / 2, y: priceY + 6, size: priceText.size, font: bold, color: ink });
  }

  const statsY = locationY - (design.showPrice ? 91 : 65);
  await drawSpecCard(doc, page, item, design, statsY, regular, bold);
  const description = design.showDescription ? item.description || product.shortDescription || product.description || "" : "";
  const descriptionLines = wrapText(clean(safeFichaText(description)), regular, 7.5, CONTENT_W).slice(0, titleLines.length > 1 ? 1 : 2);
  let descriptionY = statsY - 18;
  for (const line of descriptionLines) {
    page.drawText(line, { x: MARGIN, y: descriptionY, size: 7.5, font: regular, color: ink });
    descriptionY -= 12;
  }
  const footerY = 20;
  const hasAdvisorQr = design.showAdvisor && advisorPortal?.enabled;
  const contactX = MARGIN + 10;
  const contactWidth = CONTENT_W - 10 - (hasAdvisorQr ? 40 : 0);
  if (design.showAdvisor) {
    await drawContactIcon(doc, page, "advisor", MARGIN, footerY + 35, design.primaryColor);
    page.drawText("ASESOR", { x: contactX, y: footerY + 36, size: 7.5, font: bold, color: accent });
    const fittedAdvisorName = fitText(bold, clean(safeFichaText(advisorName)), 10, contactWidth, 7);
    page.drawText(fittedAdvisorName.text, { x: contactX, y: footerY + 23, size: fittedAdvisorName.size, font: bold, color: ink });
    if (advisorEmail) {
      await drawContactIcon(doc, page, "email", MARGIN, footerY + 12, design.labelColor);
      page.drawText(fitText(regular, clean(safeFichaText(advisorEmail)), 6.5, contactWidth, 5).text, { x: contactX, y: footerY + 11, size: 6.5, font: regular, color: muted });
    }
  }
  if (design.showPhone && advisorPhone) {
    await drawContactIcon(doc, page, "phone", MARGIN, footerY + 1, design.labelColor);
    page.drawText(fitText(regular, clean(safeFichaText(advisorPhone)), 6.5, contactWidth, 5).text, { x: contactX, y: footerY, size: 6.5, font: regular, color: muted });
  }

  if (design.showAdvisor && advisorPortal?.enabled) {
    try {
      const publicUrl = `${origin}${advisorPortalPath(organizationId, advisorPortal.slug)}`;
      const qr = await doc.embedPng(await QRCode.toBuffer(publicUrl, { type: "png", width: 160, margin: 1 }));
      const qrSize = 32;
      const qrX = FLYER_W - MARGIN - qrSize;
      const qrY = 16;
      page.drawImage(qr, { x: qrX, y: qrY, width: qrSize, height: qrSize });
    } catch { /* El flyer queda utilizable aunque no se pueda renderizar el QR. */ }
  }

  return doc.save();
}

export const POST = withPermission("catalog:access", async (session, req: Request) => {
  await ensureAdvisorPortalSchema();
  const parsed = await parseBody(req, requestSchema);
  if (!parsed.ok) return parsed.response;
  const selectedItems: FlyerItem[] = [];
  for (const item of parsed.data.items) {
    const product = await getCatalogProduct(session.organizationId, item.productId);
    if (!product) return Response.json({ error: { code: "not_found", message: "Uno de los productos ya no está disponible." } }, { status: 404 });
    selectedItems.push({ ...item, product });
  }
  const items = fillFlyerSheet(selectedItems);

  const business = await getBusinessSettings(session.organizationId);
  const design = normalizeFichaDesign({ ...business.fichaDesign, ...(parsed.data.flyerTagline === undefined ? {} : { flyerTagline: parsed.data.flyerTagline }) });
  const branding = await getBranding(session.organizationId);
  const instanceName = branding.name || business.companyName || "Catálogo comercial";
  const productIds = items.map((item) => item.product.id);
  const [members, imageRows] = await Promise.all([
    listProjectMembers(session.organizationId),
    getDb().select().from(schema.productImage)
      .where(scoped(schema.productImage.organizationId, session.organizationId, inArray(schema.productImage.productId, productIds)))
      .orderBy(asc(schema.productImage.productId), asc(schema.productImage.position), asc(schema.productImage.createdAt)),
  ]);
  for (const item of selectedItems) {
    if (item.photoIds === undefined) continue;
    const productImageIds = new Set(imageRows.filter((image) => image.productId === item.product.id).map((image) => image.id));
    if (item.photoIds.some((id) => !productImageIds.has(id))) {
      return Response.json({ error: { code: "invalid_photos", message: "Selecciona fotos que pertenezcan a la propiedad." } }, { status: 400 });
    }
  }
  const origin = new URL(process.env.APP_BASE_URL ?? new URL(req.url).origin).origin;
  const sheet = await PDFDocument.create();
  sheet.setTitle("Volantes publicitarios — hoja 4 en 1");
  sheet.setAuthor(instanceName);
  const sheetPage = sheet.addPage([PAGE_W, PAGE_H]);
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    const advisorUserId = item.advisorUserId === undefined ? item.product.assignedUserId : item.advisorUserId;
    const advisor = advisorUserId ? members.find((member) => member.userId === advisorUserId) : undefined;
    if (advisorUserId && !advisor) return Response.json({ error: { code: "invalid_advisor", message: "El asesor seleccionado ya no pertenece al equipo." } }, { status: 400 });
    const advisorPortal = advisorUserId ? await getAdvisorPortal(session.organizationId, advisorUserId) : null;
    const flyerBytes = await createFlyerPdf(item, {
      organizationId: session.organizationId,
      instanceName,
      design,
      imageRows,
      origin,
      advisorName: item.advisorName || advisor?.name || advisor?.email || "Equipo comercial",
      advisorEmail: item.advisorEmail || advisor?.email || "",
      advisorPhone: item.advisorPhone || advisorPortal?.whatsappNumber || business.phone || "",
      advisorPortal,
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
