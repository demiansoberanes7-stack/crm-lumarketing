import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { clean, wrapText } from "@/server/documents/pdf";
import { renderContratoColaboracion, renderContratoCorretaje } from "@/server/contratos/plantilla-corretaje";

export const dynamic = "force-dynamic";

const schema = z.object({
  campos: z.record(z.string(), z.string().max(2000)).refine(
    (value) => Object.keys(value).length <= 60,
    "Demasiados campos en el contrato"
  ),
  nombre: z.string().trim().max(120).optional(),
  template: z.enum(["corretaje", "colaboracion"]).default("corretaje"),
});

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 54;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BODY_SIZE = 9.5;
const LINE_HEIGHT = 14;

function esTitulo(linea: string): boolean {
  return /^[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ\s.,:0-9-]{5,}$/.test(linea) ||
    /^(PRIMERA|SEGUNDA|TERCERA|CUARTA|QUINTA|SEXTA|SEPTIMA|OCTAVA|NOVENA|DÉCIMA)\./i.test(linea);
}

export const POST = withPermission("contratos:access", async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;

  const texto = body.data.template === "colaboracion"
    ? renderContratoColaboracion(body.data.campos)
    : renderContratoCorretaje(body.data.campos);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle(body.data.template === "colaboracion" ? "Convenio privado de colaboración empresarial" : "Contrato de corretaje");
  pdf.setAuthor(session.userId);
  pdf.setSubject("Contrato generado desde el CRM");

  const pages: PDFPage[] = [];
  let page = pdf.addPage([PAGE_W, PAGE_H]);
  pages.push(page);
  let y = PAGE_H - MARGIN;
  const ink = rgb(0.13, 0.15, 0.19);

  const nuevaPagina = () => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    y = PAGE_H - MARGIN;
  };

  const dibujar = (linea: string, font: PDFFont, size: number) => {
    if (y < MARGIN + LINE_HEIGHT) nuevaPagina();
    page.drawText(clean(linea), { x: MARGIN, y, size, font, color: ink });
    y -= LINE_HEIGHT;
  };

  for (const parrafo of texto.split("\n")) {
    const contenido = parrafo.trimEnd();
    if (!contenido) {
      y -= LINE_HEIGHT / 2;
      continue;
    }
    const titulo = esTitulo(contenido);
    const font = titulo ? bold : regular;
    const size = titulo ? BODY_SIZE + 0.5 : BODY_SIZE;
    const lineas = wrapText(contenido, font, size, CONTENT_W);
    for (const linea of lineas) dibujar(linea, font, size);
  }

  pages.forEach((pdfPage, index) => {
    pdfPage.drawText(`${index + 1} / ${pages.length}`, {
      x: PAGE_W - MARGIN - 32,
      y: 30,
      size: 8,
      font: regular,
      color: rgb(0.45, 0.48, 0.52),
    });
  });

  const bytes = await pdf.save();
  const nombre = (body.data.nombre || "contrato").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="contrato-${nombre || "corretaje"}.pdf"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
});
