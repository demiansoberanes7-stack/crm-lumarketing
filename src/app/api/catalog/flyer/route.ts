import { readFile } from "node:fs/promises";
import { asc, inArray } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { safeFichaText } from "@/lib/catalog/ficha-text";
import { publicCharacteristics } from "@/lib/catalog/public-characteristics";
import { advisorPortalPath } from "@/lib/advisor-portal";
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
import { clean, fitText, pdfResponse, tryLoadLogo, wrapText } from "@/server/documents/pdf";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  items: z.array(z.object({
    productId: z.string().min(1).max(255),
    title: z.string().trim().min(1).max(120),
    number: z.string().trim().max(80),
    description: z.string().trim().max(1000),
  })).min(1).max(8),
});

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 44;
const WHITE = rgb(1, 1, 1);
function color(value: string) {
  const hex = value.replace("#", "");
  return rgb(parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255);
}

export const POST = withPermission("catalog:access", async (session, req: Request) => {
  await ensureAdvisorPortalSchema();
  const parsed = await parseBody(req, requestSchema);
  if (!parsed.ok) return parsed.response;
  const products = [];
  for (const item of parsed.data.items) {
    const product = await getCatalogProduct(session.organizationId, item.productId);
    if (!product) return Response.json({ error: { code: "not_found", message: "Uno de los productos ya no está disponible." } }, { status: 404 });
    products.push({ ...item, product });
  }
  const business = await getBusinessSettings(session.organizationId);
  const design = normalizeFichaDesign(business.fichaDesign);
  const productIds = products.map((item) => item.product.id);
  const [members, imageRows] = await Promise.all([
    listProjectMembers(session.organizationId),
    getDb().select().from(schema.productImage).where(scoped(schema.productImage.organizationId, session.organizationId, inArray(schema.productImage.productId, productIds))).orderBy(asc(schema.productImage.productId), asc(schema.productImage.position), asc(schema.productImage.createdAt)),
  ]);
  const doc = await PDFDocument.create();
  doc.setTitle("Volantes publicitarios");
  doc.setAuthor(business.companyName || "Catálogo comercial");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const orgLogo = await tryLoadLogo(business.logoUrl ?? undefined, session.organizationId);
  const embeddedLogo = orgLogo?.mime === "image/png" ? await doc.embedPng(orgLogo.data).catch(() => null) : orgLogo ? await doc.embedJpg(orgLogo.data).catch(() => null) : null;
  const header = color(design.headerColor);
  const accent = color(design.primaryColor);
  const ink = color(design.textColor);
  const muted = color(design.labelColor);
  const pale = color(design.backgroundColor);
  const origin = new URL(process.env.APP_BASE_URL ?? new URL(req.url).origin).origin;

  for (const item of products) {
    const page = doc.addPage([PAGE_W, PAGE_H]);
    const product = item.product;
    let y = PAGE_H - 55;
    page.drawRectangle({ x: 0, y: PAGE_H - 86, width: PAGE_W, height: 86, color: header });
    if (design.showLogo && embeddedLogo) {
      const scale = Math.min(110 / embeddedLogo.width, 50 / embeddedLogo.height, 1);
      page.drawImage(embeddedLogo, { x: PAGE_W - MARGIN - embeddedLogo.width * scale, y: PAGE_H - 68, width: embeddedLogo.width * scale, height: embeddedLogo.height * scale });
    }
    const company = fitText(bold, clean(safeFichaText(business.companyName || "Catálogo comercial")), 14, 350, 8);
    page.drawText(company.text, { x: MARGIN, y: y - 6, size: company.size, font: bold, color: WHITE });
    page.drawText("OPORTUNIDAD SELECCIONADA", { x: MARGIN, y: y - 27, size: 8, font: regular, color: WHITE });
    page.drawRectangle({ x: 0, y: PAGE_H - 91, width: PAGE_W, height: 5, color: accent });
    y = PAGE_H - 130;

    const title = fitText(bold, clean(safeFichaText(item.title)), 25, PAGE_W - MARGIN * 2, 13);
    page.drawText(title.text, { x: MARGIN, y, size: title.size, font: bold, color: ink });
    y -= 26;
    page.drawText(`CÓDIGO ${clean(safeFichaText(item.number || "—"))}`, { x: MARGIN, y, size: 9, font: bold, color: muted });
    y -= 25;

    const image = imageRows.find((row) => row.productId === product.id);
    if (image) {
      const path = resolveMediaFile(session.organizationId, ...(image.fichaStoragePath ?? image.storagePath).split("/"));
      if (path) {
        try {
          const bytes = await readFile(path);
          const embedded = image.fichaMimeType === "image/png" || image.mimeType === "image/png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
          const scale = Math.min((PAGE_W - MARGIN * 2) / embedded.width, 300 / embedded.height, 1);
          const width = embedded.width * scale; const height = embedded.height * scale;
          page.drawImage(embedded, { x: (PAGE_W - width) / 2, y: y - height, width, height });
          y -= height + 24;
        } catch { /* Una portada ilegible no impide descargar el volante. */ }
      }
    }

    if (design.showPrice) {
      page.drawRectangle({ x: MARGIN, y: y - 55, width: PAGE_W - MARGIN * 2, height: 60, color: pale });
      page.drawText("PRECIO", { x: MARGIN + 14, y: y - 17, size: 8, font: bold, color: muted });
      const price = fitText(bold, clean(formatMoneyCents(product.price, product.currency ?? "MXN") ?? "Consultar"), 19, PAGE_W - MARGIN * 2 - 28, 10);
      page.drawText(price.text, { x: MARGIN + 14, y: y - 43, size: price.size, font: bold, color: ink });
      y -= 78;
    }
    const flyerDescription = item.description || product.shortDescription || product.description || "";
    for (const line of wrapText(clean(safeFichaText(flyerDescription)), regular, 11, PAGE_W - MARGIN * 2).slice(0, 4)) {
      page.drawText(line, { x: MARGIN, y, size: 11, font: regular, color: ink }); y -= 16;
    }
    if (product.caracteristicas) {
      const entries = Object.entries(publicCharacteristics(product.caracteristicas, design)).slice(0, 3);
      y -= 12;
      for (const [key, value] of entries) {
        const text = fitText(regular, clean(`${key}: ${safeFichaText(value)}`), 9, PAGE_W - MARGIN * 2, 7);
        page.drawText(text.text, { x: MARGIN, y, size: text.size, font: regular, color: muted }); y -= 14;
      }
    }

    const advisor = members.find((member) => member.userId === product.assignedUserId);
    const portal = product.assignedUserId ? await getAdvisorPortal(session.organizationId, product.assignedUserId) : null;
    const footerY = 110;
    page.drawRectangle({ x: MARGIN, y: footerY - 10, width: PAGE_W - MARGIN * 2, height: 1, color: accent });
    const advisorName = advisor?.name || advisor?.email || "Equipo comercial";
    page.drawText(clean(safeFichaText(advisorName)), { x: MARGIN, y: footerY - 30, size: 11, font: bold, color: header });
    if (advisor?.email) page.drawText(clean(safeFichaText(advisor.email)), { x: MARGIN, y: footerY - 46, size: 9, font: regular, color: muted });
    const contactNumber = portal?.whatsappNumber || business.phone;
    if (contactNumber) page.drawText(clean(safeFichaText(contactNumber)), { x: MARGIN, y: footerY - 62, size: 9, font: regular, color: muted });
    if (portal?.enabled) {
      const publicUrl = `${origin}${advisorPortalPath(session.organizationId, portal.slug)}`;
      try {
        const qrBytes = await QRCode.toBuffer(publicUrl, { type: "png", width: 128, margin: 1 });
        const qr = await doc.embedPng(qrBytes);
        page.drawImage(qr, { x: PAGE_W - MARGIN - 75, y: footerY - 68, width: 68, height: 68 });
        page.drawText("Ver catálogo", { x: PAGE_W - MARGIN - 85, y: footerY - 78, size: 8, font: regular, color: header });
        const urlText = fitText(regular, clean(publicUrl), 7, 215, 5);
        page.drawText(urlText.text, { x: PAGE_W - MARGIN - 300, y: footerY + 5, size: urlText.size, font: regular, color: muted });
      } catch { /* El PDF conserva los datos de contacto aunque falle el QR. */ }
    }
  }

  return pdfResponse(await doc.save(), "volantes-publicitarios.pdf", true);
});
