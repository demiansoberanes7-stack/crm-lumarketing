import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { pdfInkOn } from "@/lib/branding";
import { changeText, chartMax, rangeText, reportBlocks, shortDay, showFigure, type Chart, type Report, type ReportLayout } from "@/lib/reports";
import { getBranding } from "@/server/branding";
import { getBusinessSettings } from "@/server/business-settings";
import { CONTENT_W, MARGIN, PAGE_H, PAGE_W, clean, drawFooterInfo, fitLines, fitText, pdfHeaderRuleY, textWidth, tryLoadLogo } from "@/server/documents/pdf";

const DARK = rgb(0.13, 0.13, 0.13);
const GRAY = rgb(0.45, 0.45, 0.45);
const ALT = rgb(0.96, 0.96, 0.96);
const LINE = rgb(0.85, 0.85, 0.85);
const hex = (value: string) => rgb(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255);

/** El reporte en papel: logo, colores de la marca y las partes que eligió el negocio. */
export async function reportDocument(organizationId: string, report: Report, layout: ReportLayout): Promise<{ bytes: Uint8Array; filename: string }> {
  const [business, branding] = await Promise.all([getBusinessSettings(organizationId), getBranding(organizationId)]);
  const name = business.companyName || branding.name;
  const accent = hex(branding.pdfColors.accent);
  const headerColor = hex(branding.pdfColors.header);
  const ink = pdfInkOn(branding.pdfColors.header);
  const headerInk = rgb(ink.r / 255, ink.g / 255, ink.b / 255);
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(clean(`Reporte de ${name}`));
  doc.setAuthor(clean(name));
  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;
  /** Lo que va junto no se parte entre dos hojas. */
  const room = (needed: number) => { if (y - needed < MARGIN + 30) { page = doc.addPage([PAGE_W, PAGE_H]); y = PAGE_H - MARGIN; } };
  const put = (text: string, x: number, at: number, size: number, font: PDFFont, color = DARK) => page.drawText(clean(text), { x, y: at, size, font, color });
  const right = (text: string, edge: number, at: number, size: number, font: PDFFont, color = DARK) => put(text, edge - textWidth(font, clean(text), size), at, size, font, color);

  // ── Encabezado ──
  let bottom = y - 24;
  const logo = await tryLoadLogo(business.logoUrl, organizationId);
  const image = logo ? await (logo.mime === "image/png" ? doc.embedPng(logo.data) : doc.embedJpg(logo.data)).catch(() => null) : null;
  if (image) {
    const scale = Math.min(260 / image.width, 90 / image.height);
    page.drawImage(image, { x: MARGIN, y: y - image.height * scale + 5, width: image.width * scale, height: image.height * scale });
    bottom = y - image.height * scale + 5;
  } else {
    const title = fitLines(bold, name, 20, CONTENT_W - 180, 2, 10);
    title.lines.forEach((line, index) => put(line, MARGIN, y - 12 - index * (title.size + 2), title.size, bold));
    bottom = y - 12 - title.lines.length * (title.size + 2);
  }
  right("Fecha de emisión", PAGE_W - MARGIN, y - 4, 8, regular, GRAY);
  right(new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: business.timezone }).format(new Date()), PAGE_W - MARGIN, y - 17, 10, regular);
  y = pdfHeaderRuleY(bottom, y - 24, 12);
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, color: accent, thickness: 1.5 });
  y -= 28;
  put("REPORTE DE RESULTADOS", MARGIN, y, 16, bold);
  y -= 16;
  put(`Periodo: ${rangeText(report.range)}`, MARGIN, y, 10, regular, GRAY);
  y -= 13;
  put(`Se compara con: ${rangeText(report.previous)}`, MARGIN, y, 10, regular, GRAY);
  y -= 26;

  const drawChart = (chart: Chart) => {
    const max = chartMax(chart);
    const show = (value: number) => showFigure(value, chart.money, report.currency);
    if (chart.kind === "bars") {
      const rows = chart.rows.slice(0, 10);
      room(rows.length * 18 + 24);
      put(chart.title, MARGIN, y, 9, bold);
      y -= 16;
      for (const row of rows) {
        const label = fitText(regular, clean(row.label), 9, 150, 7);
        put(label.text, MARGIN, y, label.size, regular);
        const width = Math.max(2, (row.value / max) * (CONTENT_W - 260));
        page.drawRectangle({ x: MARGIN + 160, y: y - 2, width, height: 11, color: accent });
        put(show(row.value), MARGIN + 168 + width, y, 9, bold);
        y -= 18;
      }
      y -= 8;
      return;
    }
    const height = 90;
    room(height + 56);
    put(chart.title, MARGIN, y, 9, bold);
    let x = PAGE_W - MARGIN;
    for (const item of [...chart.series].reverse()) {
      x -= textWidth(regular, clean(item.label), 8);
      put(item.label, x, y, 8, regular, GRAY);
      x -= 11;
      page.drawRectangle({ x, y: y - 0.5, width: 7, height: 7, color: hex(item.color) });
      x -= 12;
    }
    y -= 16;
    right(show(max), PAGE_W - MARGIN, y - 2, 7, regular, GRAY);
    y -= height + 6;
    page.drawLine({ start: { x: MARGIN, y: y + height }, end: { x: PAGE_W - MARGIN, y: y + height }, color: LINE, thickness: 0.5 });
    const slot = CONTENT_W / chart.days.length;
    const bar = Math.min(18, (slot * 0.76) / chart.series.length);
    chart.days.forEach((_, index) => chart.series.forEach((item, position) => {
      const value = item.values[index]!;
      if (value <= 0) return;
      page.drawRectangle({ x: MARGIN + slot * index + (slot - bar * chart.series.length) / 2 + bar * position, y, width: Math.max(1, bar - 0.8), height: Math.max(1, (value / max) * height), color: hex(item.color) });
    }));
    page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, color: GRAY, thickness: 0.75 });
    // Solo las fechas que caben sin encimarse.
    const every = Math.ceil(chart.days.length / 8);
    chart.days.forEach((value, index) => {
      if (index % every) return;
      const text = clean(shortDay(value));
      put(text, MARGIN + slot * index + slot / 2 - textWidth(regular, text, 7) / 2, y - 10, 7, regular, GRAY);
    });
    y -= 28;
  };

  const drawTable = ({ head, rows }: { head: string[]; rows: string[][] }) => {
    const edges = [MARGIN + CONTENT_W - 210, MARGIN + CONTENT_W - 130, MARGIN + CONTENT_W - 8];
    const heading = () => {
      page.drawRectangle({ x: MARGIN, y: y - 5, width: CONTENT_W, height: 18, color: headerColor });
      put(head[0]!, MARGIN + 8, y, 8.5, bold, headerInk);
      head.slice(1).forEach((text, index) => right(text, edges[index]!, y, 8.5, bold, headerInk));
      y -= 18;
    };
    room(56);
    heading();
    rows.forEach((row, index) => {
      const before = page;
      room(18);
      if (page !== before) heading();
      if (index % 2 === 0) page.drawRectangle({ x: MARGIN, y: y - 5, width: CONTENT_W, height: 16, color: ALT });
      const label = fitText(regular, clean(row[0]!), 9, CONTENT_W - 280, 6.5);
      put(label.text, MARGIN + 8, y, label.size, regular);
      row.slice(1).forEach((text, column) => right(text, edges[column]!, y, 9, column === 2 ? bold : regular));
      y -= 16;
    });
    y -= 14;
  };

  const blocks = reportBlocks(report, layout);
  if (blocks.length === 0) put("En este periodo no hay movimientos que mostrar.", MARGIN, y, 11, regular, GRAY);
  for (const block of blocks) {
    room(90);
    put(block.title, MARGIN, y, 12, bold);
    page.drawRectangle({ x: MARGIN, y: y - 6, width: 28, height: 2, color: accent });
    y -= 22;
    const columns = 3;
    const gap = 8;
    const width = (CONTENT_W - gap * (columns - 1)) / columns;
    for (let start = 0; start < block.figures.length; start += columns) {
      room(58);
      block.figures.slice(start, start + columns).forEach((item, index) => {
        const x = MARGIN + index * (width + gap);
        page.drawRectangle({ x, y: y - 40, width, height: 48, color: ALT, borderColor: LINE, borderWidth: 0.5 });
        put(item.label, x + 9, y - 5, 8, regular, GRAY);
        const value = fitText(bold, clean(showFigure(item.value, item.money, report.currency)), 14, width - 18, 8);
        put(value.text, x + 9, y - 21, value.size, bold);
        put(changeText(item), x + 9, y - 33, 7.5, regular, GRAY);
      });
      y -= 56;
    }
    if (block.figures.length) y -= 8;
    if (block.chart) drawChart(block.chart);
    if (block.table) drawTable(block.table);
    y -= 6;
  }

  const pages = doc.getPages();
  const contact = [name, business.phone, business.email, business.website].filter(Boolean).join("   |   ");
  pages.forEach((item, index) => {
    item.drawLine({ start: { x: MARGIN, y: 42 }, end: { x: PAGE_W - MARGIN, y: 42 }, color: accent, thickness: 0.75 });
    drawFooterInfo(item, regular, contact, { x: MARGIN, y: 30, maxWidth: CONTENT_W - 60, color: GRAY });
    const number = `Página ${index + 1} de ${pages.length}`;
    item.drawText(number, { x: PAGE_W - MARGIN - textWidth(regular, number, 8), y: 30, size: 8, font: regular, color: GRAY });
  });
  return { bytes: await doc.save(), filename: `Reporte-${report.range.from}-${report.range.to}.pdf` };
}
