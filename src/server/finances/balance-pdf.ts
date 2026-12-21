import { PDFDocument, StandardFonts, rgb, type RGB } from "pdf-lib";
import { financialReport } from "./report";
import { getBusinessSettings } from "@/server/business-settings";
import { getBranding } from "@/server/branding";
import { pdfInkOn } from "@/lib/branding";
import { fitColumnWidths } from "@/server/finances/balance-pdf-layout";
import {
  clean,
  fitText,
  money,
  pdfHeaderRuleY,
  tryLoadLogo,
  wrapText,
  CONTENT_W,
  MARGIN,
  PAGE_H,
  PAGE_W,
} from "@/server/documents/pdf";

const DARK = rgb(0.13, 0.13, 0.13);
const GRAY = rgb(0.45, 0.45, 0.45);
const ROW_ALT = rgb(0.96, 0.96, 0.96);
const GREEN = rgb(0.15, 0.55, 0.25);
const RED = rgb(0.75, 0.2, 0.2);

/** Hex de la marca (0-255) → tinta pdf-lib (0-1). */
function hexRgb(hex: string) {
  return rgb(
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255
  );
}

/** Columna sin color propio: la tinta normal del documento. */
const NEUTRAL = (): RGB => DARK;

export async function balancePdf(organizationId: string, period: { from: Date; to: Date }) {
  const report = await financialReport(organizationId, period);
  const [bs, branding] = await Promise.all([
    getBusinessSettings(organizationId),
    getBranding(organizationId),
  ]);

  // Colores configurados en Configuración → Marca (mismos que cotización y
  // expediente): las cabeceras dejan de ser gris carbón genérico.
  const HEADER_BG = hexRgb(branding.pdfColors.header);
  const ACCENT = hexRgb(branding.pdfColors.accent);
  const ink = pdfInkOn(branding.pdfColors.header);
  const HEADER_INK = rgb(ink.r / 255, ink.g / 255, ink.b / 255);

  const from = period.from.toISOString().slice(0, 10);
  const to = period.to.toISOString().slice(0, 10);

  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  doc.setTitle(`Balance ${from} a ${to}`);
  doc.setAuthor(bs.companyName || "Zorro Tech");

  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  const checkPage = (needed: number) => {
    if (y - needed < MARGIN + 40) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN;
    }
  };

  const companyName = bs.companyName || "Zorro Tech";

  // ─── HEADER: Logo/company (left) + Date (right) ───
  const headerTop = y;
  const logoData = await tryLoadLogo(bs.logoUrl, organizationId);
  const dateWidth = 150;
  let leftContentBottom = headerTop - 24;
  let logoDrawn = false;
  if (logoData && logoData.mime === "image/png") {
    try {
      const img = await doc.embedPng(logoData.data);
      const scale = Math.min(280 / img.width, 64 / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      const imageY = headerTop - h + 5;
      page.drawImage(img, { x: MARGIN, y: imageY, width: w, height: h });
      leftContentBottom = imageY;
      logoDrawn = true;
    } catch { /* fall through */ }
  } else if (logoData && logoData.mime === "image/jpeg") {
    try {
      const img = await doc.embedJpg(logoData.data);
      const scale = Math.min(280 / img.width, 64 / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      const imageY = headerTop - h + 5;
      page.drawImage(img, { x: MARGIN, y: imageY, width: w, height: h });
      leftContentBottom = imageY;
      logoDrawn = true;
    } catch { /* fall through */ }
  }
  if (!logoDrawn) {
    const company = fitText(bold, clean(companyName), 22, CONTENT_W - dateWidth - 20, 9);
    page.drawText(company.text, { x: MARGIN, y: headerTop, size: company.size, font: bold, color: DARK });
    leftContentBottom = headerTop - company.size - 3;
  }

  // Date on the right
  const now = new Date();
  const dateStr = now.toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });
  const date = fitText(regular, clean(dateStr), 11, dateWidth, 8);
  const dateWidthUsed = regular.widthOfTextAtSize(date.text, date.size);
  page.drawText(date.text, { x: PAGE_W - MARGIN - dateWidthUsed, y: headerTop, size: date.size, font: regular, color: GRAY });

  // El filete se dibuja bajo el contenido más bajo de ambas columnas.
  const ruleY = pdfHeaderRuleY(leftContentBottom, headerTop - date.size - 3, 12);
  page.drawLine({
    start: { x: MARGIN, y: ruleY },
    end: { x: PAGE_W - MARGIN, y: ruleY },
    color: ACCENT,
    thickness: 1,
  });
  y = ruleY - 22;

  // ─── TITLE ───
  page.drawText("BALANCE GENERAL", { x: MARGIN, y, size: 14, font: bold, color: DARK });
  y -= 16;
  page.drawText(`Periodo: ${from} al ${to}`, { x: MARGIN, y, size: 10, font: regular, color: GRAY });
  y -= 30;

  // ─── SUMMARY CARDS (3 columns) ───
  checkPage(60);
  const cardW = CONTENT_W / 3;
  const cardH = 50;

  // Card: Ingresos
  page.drawRectangle({ x: MARGIN, y: y - cardH + 10, width: cardW - 8, height: cardH, color: rgb(0.94, 0.98, 0.94) });
  page.drawText("INGRESOS", { x: MARGIN + 12, y, size: 9, font: bold, color: GREEN });
  const incomeLabel = fitText(bold, clean(money(report.balance.ingresos)), 14, cardW - 24, 7);
  page.drawText(incomeLabel.text, { x: MARGIN + 12, y: y - 20, size: incomeLabel.size, font: bold, color: GREEN });

  // Card: Egresos
  page.drawRectangle({ x: MARGIN + cardW, y: y - cardH + 10, width: cardW - 8, height: cardH, color: rgb(1, 0.94, 0.94) });
  page.drawText("EGRESOS", { x: MARGIN + cardW + 12, y, size: 9, font: bold, color: RED });
  const expenseLabel = fitText(bold, clean(money(report.balance.egresos)), 14, cardW - 24, 7);
  page.drawText(expenseLabel.text, { x: MARGIN + cardW + 12, y: y - 20, size: expenseLabel.size, font: bold, color: RED });

  // Card: Balance
  const balanceColor = report.balance.balance >= 0 ? GREEN : RED;
  const balanceBg = report.balance.balance >= 0 ? rgb(0.94, 0.98, 0.94) : rgb(1, 0.94, 0.94);
  page.drawRectangle({ x: MARGIN + cardW * 2, y: y - cardH + 10, width: cardW - 8, height: cardH, color: balanceBg });
  page.drawText("BALANCE", { x: MARGIN + cardW * 2 + 12, y, size: 9, font: bold, color: balanceColor });
  const balanceLabel = fitText(bold, clean(money(report.balance.balance)), 14, cardW - 24, 7);
  page.drawText(balanceLabel.text, { x: MARGIN + cardW * 2 + 12, y: y - 20, size: balanceLabel.size, font: bold, color: balanceColor });

  y -= cardH + 30;

  // ─── TABLE HELPER ───
  // Cada celda se envuelve según el ancho real de su columna; el PDF anterior
  // usaba suma de anchos mayor al área imprimible y dibujaba texto encimado.
  function fitToWidth(text: string, font: typeof regular, size: number, maxWidth: number): string {
    const cleanText = clean(text).replace(/\s+/g, " ").trim();
    if (font.widthOfTextAtSize(cleanText, size) <= maxWidth) return cleanText;
    let result = cleanText;
    while (result.length > 1 && font.widthOfTextAtSize(`${result}...`, size) > maxWidth) {
      result = result.slice(0, -1);
    }
    return `${result.trimEnd()}...`;
  }

  function drawTable(
    title: string,
    headers: string[],
    colWidths: number[],
    rows: string[][],
    columnColors?: ((val: string) => RGB)[],
  ) {
    if (rows.length === 0) return;
    const widths = fitColumnWidths(colWidths, CONTENT_W);

    checkPage(40);
    page.drawText(title, { x: MARGIN, y, size: 11, font: bold, color: DARK });
    y -= 20;

    // Header
    page.drawRectangle({ x: MARGIN, y: y - 4, width: CONTENT_W, height: 20, color: HEADER_BG });
    let xOff = MARGIN;
    for (let i = 0; i < headers.length; i++) {
      const available = widths[i]! - 16;
      page.drawText(fitToWidth(headers[i]!, bold, 9, available), { x: xOff + 8, y: y + 2, size: 9, font: bold, color: HEADER_INK });
      xOff += widths[i]!;
    }
    y -= 20;

    // Rows
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]!;
      const cellLines = row.map((value, index) => wrapText(clean(value).replace(/\s+/g, " ").trim(), regular, 8, widths[index]! - 16));
      const rowHeight = Math.max(16, Math.min(3, Math.max(...cellLines.map((lines) => lines.length))) * 11 + 5);
      checkPage(rowHeight + 2);
      if (r % 2 === 0) {
        page.drawRectangle({ x: MARGIN, y: y - 4, width: CONTENT_W, height: rowHeight, color: ROW_ALT });
      }
      xOff = MARGIN;
      for (let c = 0; c < row.length; c++) {
        const colorFn = columnColors?.[c] ?? null;
        const color = colorFn ? colorFn(row[c]!) : DARK;
        const lines = cellLines[c]!.slice(0, 3);
        if (cellLines[c]!.length > 3 && lines.length) lines[2] = fitToWidth(`${lines[2]}...`, regular, 8, widths[c]! - 16);
        lines.forEach((line, lineIndex) => {
          page.drawText(fitToWidth(line, regular, 8, widths[c]! - 16), { x: xOff + 8, y: y - lineIndex * 11, size: 8, font: regular, color });
        });
        xOff += widths[c]!;
      }
      y -= rowHeight;
    }
    y -= 16;
  }

  // ─── INGRESOS TABLE ───
  const ingresoRows = report.pagosRecientes.map((p) => [
    p.fecha.toISOString().slice(0, 10),
    money(p.monto),
    p.metodo,
    p.referencia ?? "-",
    p.notas ?? "-",
  ]);
  drawTable(
    "INGRESOS",
    ["Fecha", "Monto", "Método", "Referencia", "Notas"],
    [72, 78, 85, 130, 130],
    ingresoRows,
    [NEUTRAL, () => GREEN, NEUTRAL, NEUTRAL, NEUTRAL],
  );

  // ─── EGRESOS TABLE ───
  const egresoRows = report.gastosRecientes.map((g) => [
    g.fecha.toISOString().slice(0, 10),
    money(g.monto),
    g.descripcion,
    g.categoria,
    g.metodo,
  ]);
  drawTable(
    "EGRESOS",
    ["Fecha", "Monto", "Descripción", "Categoría", "Método"],
    [75, 78, 130, 95, 117],
    egresoRows,
    [NEUTRAL, () => RED, NEUTRAL, NEUTRAL, NEUTRAL],
  );

  // ─── CUENTAS POR COBRAR TABLE ───
  const cxcRows = report.cuentasPorCobrar.map((c) => [
    c.concept,
    money(c.totalAmount),
    money(c.paidAmount),
    money(c.totalAmount - c.paidAmount),
    c.status === "pagado" ? "Pagado" : "Pendiente",
  ]);
  drawTable(
    "CUENTAS POR COBRAR",
    ["Concepto", "Total", "Pagado", "Pendiente", "Estado"],
    [135, 90, 90, 95, 85],
    cxcRows,
    [NEUTRAL, NEUTRAL, NEUTRAL, (v) => (v === "$0.00" ? GREEN : RED), (v) => (v === "Pagado" ? GREEN : RED)],
  );

  // ─── FOOTER (phone | email | website) + page numbers ───
  const pages = doc.getPages();
  const footerY = 30;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]!;
    p.drawLine({ start: { x: MARGIN, y: footerY + 12 }, end: { x: PAGE_W - MARGIN, y: footerY + 12 }, color: ACCENT, thickness: 0.75 });
    const parts: string[] = [];
    if (bs.phone) parts.push(bs.phone);
    if (bs.email) parts.push(bs.email);
    if (bs.website) parts.push(bs.website);
    if (parts.length) {
      p.drawText(clean(parts.join("   |   ")).slice(0, 120), { x: MARGIN, y: footerY, size: 8, font: regular, color: GRAY });
    }
    p.drawText(`${i + 1} / ${pages.length}`, { x: PAGE_W - MARGIN - 30, y: footerY, size: 8, font: regular, color: GRAY });
  }

  return { bytes: await doc.save(), filename: `Balance-${from}-${to}.pdf` };
}
