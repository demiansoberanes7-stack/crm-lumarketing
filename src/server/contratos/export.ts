import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { strToU8, zipSync } from "fflate";
import { clean, textWidth } from "@/server/documents/pdf";
import type { ContractDocument } from "@/server/contratos/plantilla-corretaje";

export type PaperSize = "letter" | "oficio" | "a4";

export const PAPER_OPTIONS: Record<PaperSize, { label: string; widthCm: number; heightCm: number; widthPt: number; heightPt: number }> = {
  letter: { label: "Carta", widthCm: 21.59, heightCm: 27.94, widthPt: 612, heightPt: 792 },
  oficio: { label: "Oficio", widthCm: 21.59, heightCm: 34, widthPt: 612, heightPt: 34 / 2.54 * 72 },
  a4: { label: "A4", widthCm: 21, heightCm: 29.7, widthPt: 21 / 2.54 * 72, heightPt: 29.7 / 2.54 * 72 },
};

const CM_TO_PT = 72 / 2.54;
const TOP_BOTTOM_MARGIN = 2.5 * CM_TO_PT;
const SIDE_MARGIN = 3 * CM_TO_PT;
const BODY_SIZE = 12;
const LINE_HEIGHT = BODY_SIZE * 1.5;
const PARAGRAPH_AFTER = 6;
const INK = rgb(0, 0, 0);

type Word = { text: string; bold: boolean; font: PDFFont; width: number };

function wrapRuns(
  runs: ContractDocument["paragraphs"][number]["runs"],
  regular: PDFFont,
  bold: PDFFont,
  size: number,
  maxWidth: number
): Word[][] {
  const lines: Word[][] = [[]];
  let lineWidth = 0;
  const space = textWidth(regular, " ", size);
  const addWord = (text: string, isBold: boolean) => {
    const font = isBold ? bold : regular;
    const width = textWidth(font, text, size);
    const line = lines[lines.length - 1]!;
    const nextWidth = lineWidth + (line.length ? space : 0) + width;
    if (line.length && nextWidth > maxWidth) {
      lines.push([]);
      lineWidth = 0;
    }
    const current = lines[lines.length - 1]!;
    current.push({ text, bold: isBold, font, width });
    lineWidth += (current.length > 1 ? space : 0) + width;
  };

  for (const run of runs) {
    const text = clean(run.text).replace(/\s+/g, " ").trim();
    for (const original of text.split(" ").filter(Boolean)) {
      const font = run.bold ? bold : regular;
      if (textWidth(font, original, size) <= maxWidth) {
        addWord(original, Boolean(run.bold));
        continue;
      }
      let part = "";
      for (const char of Array.from(original)) {
        if (part && textWidth(font, part + char, size) > maxWidth) {
          addWord(part, Boolean(run.bold));
          part = char;
        } else part += char;
      }
      if (part) addWord(part, Boolean(run.bold));
    }
  }
  return lines.filter((line) => line.length > 0);
}

function drawLine(page: PDFPage, line: Word[], y: number, maxWidth: number, justify: boolean) {
  const natural = line.reduce((sum, word) => sum + word.width, 0);
  const gaps = Math.max(0, line.length - 1);
  const gap = justify && gaps ? Math.max(0, (maxWidth - natural) / gaps) : 0;
  const normalGap = line[0] ? textWidth(line[0].font, " ", BODY_SIZE) : 0;
  let x = SIDE_MARGIN;
  for (let index = 0; index < line.length; index++) {
    const word = line[index]!;
    page.drawText(word.text, { x, y: y - BODY_SIZE, size: BODY_SIZE, font: word.font, color: INK });
    x += word.width + (index < gaps ? (justify ? gap : normalGap) : 0);
  }
}

export async function buildContractPdf(contract: ContractDocument, paperSize: PaperSize, author: string): Promise<Uint8Array> {
  const pageSpec = PAPER_OPTIONS[paperSize] ?? PAPER_OPTIONS.letter;
  const pageWidth = pageSpec.widthPt;
  const pageHeight = pageSpec.heightPt;
  const contentWidth = pageWidth - SIDE_MARGIN * 2;
  const doc = await PDFDocument.create();
  // pdf-lib no incluye Arial; Times Roman es su fuente estándar compatible y
  // se usa como fallback legal legible sin depender de fuentes del servidor.
  const regular = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  doc.setTitle(contract.title);
  doc.setAuthor(author);
  doc.setSubject("Contrato generado desde el CRM");

  const pages: PDFPage[] = [];
  let page = doc.addPage([pageWidth, pageHeight]);
  pages.push(page);
  let y = pageHeight - TOP_BOTTOM_MARGIN;
  const newPage = () => {
    page = doc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    y = pageHeight - TOP_BOTTOM_MARGIN;
  };
  const linesFor = (paragraph: ContractDocument["paragraphs"][number], size = BODY_SIZE) =>
    wrapRuns(paragraph.runs, regular, bold, size, contentWidth);

  const drawParagraph = (paragraph: ContractDocument["paragraphs"][number]) => {
    const lines = linesFor(paragraph);
    if (!lines.length) return;
    if (paragraph.kind === "section" && y - TOP_BOTTOM_MARGIN < LINE_HEIGHT * 2 + PARAGRAPH_AFTER) newPage();
    let cursor = 0;
    while (cursor < lines.length) {
      let capacity = Math.floor((y - TOP_BOTTOM_MARGIN) / LINE_HEIGHT);
      if (capacity < 2 && lines.length - cursor > 1) {
        newPage();
        capacity = Math.floor((y - TOP_BOTTOM_MARGIN) / LINE_HEIGHT);
      }
      let count = Math.min(capacity, lines.length - cursor);
      if (count > 1 && lines.length - cursor - count === 1) count -= 1;
      if (count < 1) { newPage(); continue; }
      for (let i = 0; i < count; i++) {
        const line = lines[cursor + i]!;
        const isLast = cursor + i === lines.length - 1;
        drawLine(page, line, y, contentWidth, paragraph.kind !== "section" && !isLast && line.length > 1);
        y -= LINE_HEIGHT;
      }
      cursor += count;
      if (cursor < lines.length) newPage();
    }
    y -= PARAGRAPH_AFTER;
  };

  const title = clean(contract.title);
  const titleLines = wrapRuns([{ text: title, bold: true }], regular, bold, 14, contentWidth);
  for (const titleLine of titleLines) {
    const text = titleLine.map((word) => word.text).join(" ");
    const titleWidth = textWidth(bold, text, 14);
    page.drawText(text, { x: Math.max(SIDE_MARGIN, (pageWidth - titleWidth) / 2), y: y - 14, size: 14, font: bold, color: INK });
    y -= 14 * 1.5;
  }
  y -= PARAGRAPH_AFTER * 2;

  const closingIndex = contract.paragraphs.findIndex((paragraph) => paragraph.kind === "closing");
  const bodyParagraphs = closingIndex >= 0 ? contract.paragraphs.filter((_, index) => index !== closingIndex) : contract.paragraphs;
  const closeParagraph = closingIndex >= 0 ? contract.paragraphs[closingIndex]! : null;
  for (let index = 0; index < bodyParagraphs.length; index++) {
    const paragraph = bodyParagraphs[index]!;
    if (paragraph.kind === "section") {
      const following = bodyParagraphs[index + 1];
      const nextLineCount = following ? Math.min(2, linesFor(following).length) : 0;
      if (y - TOP_BOTTOM_MARGIN < LINE_HEIGHT * (1 + nextLineCount) + PARAGRAPH_AFTER * 2) newPage();
    }
    drawParagraph(paragraph);
  }

  // Nombre y calidad completos: el bloque crece con los renglones que necesite.
  const signatureRow = (group: ContractDocument["signatures"][number]) => {
    const cellWidth = contentWidth / Math.max(1, group.length);
    const cells = group.map((signature) => ([
      ...wrapRuns([{ text: signature.name }], regular, bold, 10, cellWidth - 12),
      ...wrapRuns([{ text: signature.role }], regular, bold, 10, cellWidth - 12),
    ].map((words) => words.map((word) => word.text).join(" "))));
    return { cellWidth, cells, height: Math.max(64, 28 + Math.max(...cells.map((lines) => lines.length)) * 12) };
  };
  const signatureRows = contract.signatures.filter((group) => group.length).map(signatureRow);

  const closingLines = closeParagraph ? linesFor(closeParagraph).length : 0;
  const signatureHeight = signatureRows.reduce((sum, row) => sum + row.height, 0) + 12;
  if (closeParagraph && y - TOP_BOTTOM_MARGIN < closingLines * LINE_HEIGHT + signatureHeight + PARAGRAPH_AFTER) newPage();
  if (closeParagraph) drawParagraph(closeParagraph);

  for (const { cellWidth, cells, height } of signatureRows) {
    if (y - TOP_BOTTOM_MARGIN < height) newPage();
    cells.forEach((lines, index) => {
      const x = SIDE_MARGIN + index * cellWidth + 6;
      const lineY = y - 4;
      page.drawLine({ start: { x, y: lineY }, end: { x: x + cellWidth - 12, y: lineY }, thickness: 0.7, color: INK });
      lines.forEach((line, row) => {
        page.drawText(line, { x, y: lineY - 15 - row * 12, size: 10, font: regular, color: INK });
      });
    });
    y -= height;
  }

  for (const annex of contract.annexes) {
    newPage();
    const annexTitle = clean(annex.title);
    const annexTitleLines = wrapRuns([{ text: annexTitle, bold: true }], regular, bold, 14, contentWidth);
    for (const annexLine of annexTitleLines) {
      const text = annexLine.map((word) => word.text).join(" ");
      const width = textWidth(bold, text, 14);
      page.drawText(text, { x: (pageWidth - width) / 2, y: y - 14, size: 14, font: bold, color: INK });
      y -= 21;
    }
    y -= 9;
    annex.paragraphs.forEach(drawParagraph);
  }

  pages.forEach((pdfPage, index) => {
    const label = `Página ${index + 1} de ${pages.length}`;
    const width = textWidth(regular, label, 10);
    pdfPage.drawText(label, { x: (pageWidth - width) / 2, y: 28, size: 10, font: regular, color: INK });
  });
  return doc.save();
}

function xml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function runXml(text: string, bold = false): string {
  const properties = bold ? "<w:rPr><w:b/></w:rPr>" : "";
  return `<w:r>${properties}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;
}

function paragraphXml(paragraph: ContractDocument["paragraphs"][number], styleId?: string) {
  const style = styleId ?? (paragraph.kind === "section" ? "ContractSection" : paragraph.kind === "closing" ? "ContractClosing" : paragraph.kind === "declaration" ? "ContractDeclaration" : "Normal");
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${paragraph.runs.map((run) => runXml(run.text, run.bold)).join("")}</w:p>`;
}

function fieldXml(name: "PAGE" | "NUMPAGES") {
  return `<w:fldSimple w:instr="${name}"><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="20"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple>`;
}

function signatureTableXml(groups: ContractDocument["signatures"], totalWidth: number): string {
  const columns = Math.max(1, ...groups.map((group) => group.length));
  const width = Math.floor(totalWidth / columns);
  const rows = groups.map((group) => {
    const cells = Array.from({ length: columns }, (_, index) => {
      const signature = group[index];
      if (!signature) return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:pStyle w:val="SignatureRole"/></w:pPr></w:p></w:tc>`;
      return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:pStyle w:val="SignatureLine"/></w:pPr>${runXml("_______________________________")}</w:p>
        <w:p><w:pPr><w:pStyle w:val="SignatureName"/></w:pPr>${runXml(signature.name)}</w:p>
        <w:p><w:pPr><w:pStyle w:val="SignatureRole"/></w:pPr>${runXml(signature.role)}</w:p>
      </w:tc>`;
    }).join("");
    return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;
  }).join("");
  const nilBorders = ["top", "left", "bottom", "right", "insideH", "insideV"].map((side) => `<w:${side} w:val="nil"/>`).join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="${totalWidth}" w:type="dxa"/><w:tblBorders>${nilBorders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${Array.from({ length: columns }, () => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>${rows}</w:tbl>`;
}

export function buildContractDocx(contract: ContractDocument, paperSize: PaperSize): Uint8Array {
  const paper = PAPER_OPTIONS[paperSize] ?? PAPER_OPTIONS.letter;
  const widthTwips = Math.round(paper.widthPt * 20);
  const heightTwips = Math.round(paper.heightPt * 20);
  const topBottom = Math.round(2.5 / 2.54 * 1440);
  const side = Math.round(3 / 2.54 * 1440);
  const contentWidthTwips = widthTwips - side * 2;
  const titleParagraph: ContractDocument["paragraphs"][number] = { kind: "section", runs: [{ text: contract.title, bold: true }] };
  const closingIndex = contract.paragraphs.findIndex((paragraph) => paragraph.kind === "closing");
  const earlier = closingIndex >= 0 ? contract.paragraphs.filter((_, index) => index !== closingIndex) : contract.paragraphs;
  const closing = closingIndex >= 0 ? contract.paragraphs[closingIndex] : null;
  const paragraphs = [paragraphXml(titleParagraph, "ContractTitle"), ...earlier.map((paragraph) => paragraphXml(paragraph))];
  if (closing) paragraphs.push(paragraphXml(closing, "ContractClosing"));
  paragraphs.push(signatureTableXml(contract.signatures, contentWidthTwips));
  for (const annex of contract.annexes) {
    paragraphs.push(`<w:p><w:pPr><w:pStyle w:val="ContractAnnexTitle"/><w:pageBreakBefore/></w:pPr>${runXml(annex.title, true)}</w:p>`);
    paragraphs.push(...annex.paragraphs.map((paragraph) => paragraphXml(paragraph)));
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${paragraphs.join("")}<w:sectPr><w:footerReference w:type="default" r:id="rId1"/><w:pgSz w:w="${widthTwips}" w:h="${heightTwips}"/><w:pgMar w:top="${topBottom}" w:right="${side}" w:bottom="${topBottom}" w:left="${side}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:color w:val="000000"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/><w:jc w:val="both"/><w:ind w:firstLine="0"/><w:widowControl/></w:pPr></w:pPrDefault></w:docDefaults>
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:altName w:val="Times New Roman"/><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:color w:val="000000"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="es-MX"/></w:rPr><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/><w:jc w:val="both"/><w:ind w:firstLine="0"/><w:widowControl/></w:pPr></w:style>
    <w:style w:type="paragraph" w:styleId="ContractTitle"><w:name w:val="Título del contrato"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:keepNext/><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="ContractSection"><w:name w:val="Encabezado de sección"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="ContractDeclaration"><w:name w:val="Declaración"/><w:basedOn w:val="Normal"/></w:style>
    <w:style w:type="paragraph" w:styleId="ContractClosing"><w:name w:val="Cierre y firmas"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr></w:style>
    <w:style w:type="paragraph" w:styleId="ContractAnnexTitle"><w:name w:val="Título de anexo"/><w:basedOn w:val="ContractTitle"/></w:style>
    <w:style w:type="paragraph" w:styleId="SignatureLine"><w:name w:val="Línea de firma"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="SignatureName"><w:name w:val="Nombre de firma"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="SignatureRole"><w:name w:val="Calidad de firma"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="ContractFooter"><w:name w:val="Pie de página"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
  </w:styles>`;
  const footerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:pStyle w:val="ContractFooter"/></w:pPr>${runXml("Página ")}${fieldXml("PAGE")}${runXml(" de ")}${fieldXml("NUMPAGES")}</w:p></w:ftr>`;
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    "word/document.xml": strToU8(documentXml),
    "word/styles.xml": strToU8(stylesXml),
    "word/footer1.xml": strToU8(footerXml),
    "word/_rels/document.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
  };
  return zipSync(files, { level: 6 });
}
