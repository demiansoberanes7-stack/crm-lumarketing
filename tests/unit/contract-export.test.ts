import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { strFromU8, unzipSync } from "fflate";
import { buildContractDocx, buildContractPdf, PAPER_OPTIONS } from "@/server/contratos/export";
import { buildContratoCorretaje } from "@/server/contratos/plantilla-corretaje";

const contract = buildContratoCorretaje({
  COMPRADOR: "Ana Pérez",
  RFC_COMPRADOR: "PEPA900101ABC",
  CORREDORA: "Empresa Ejemplo, S.A. de C.V.",
  RFC_CORREDORA: "EJE900101ABC",
  DOMICILIO_CORREDORA: "Calle 1, Tijuana",
  TELEFONOS_CORREDORA: "6640000000",
  DOMICILIO: "Calle 2, Tijuana",
  TELEFONO: "6640000001",
  NACIMIENTO: "1990-01-01",
  LUGAR_NACIMIENTO: "Tijuana",
  OCUPACION: "Comerciante",
  ESTADO_CIVIL: "Soltera",
  EMPRESA: "Empresa titular",
  INMUEBLE: "Inmueble descrito",
  MONEDA: "MXN",
  MONTO: "100000",
  ENGANCHE: "20000",
  SALDO: "80000",
  FECHA_LIMITE: "2026-12-20",
  VIGENCIA: "2027-01-20",
  CIUDAD: "Tijuana",
  ESTADO_JURISDICCION: "Baja California",
  FECHA_FIRMA: "2026-12-14",
  TESTIGO_UNO: "Testigo Uno",
  TESTIGO_DOS: "Testigo Dos",
});

describe("exportación de contratos", () => {
  it.each(["letter", "oficio", "a4"] as const)("crea PDF en tamaño de papel %s", async (paper) => {
      const pdf = await PDFDocument.load(await buildContractPdf(contract, paper, "test"));
      const size = pdf.getPages()[0]!.getSize();
      expect(size.width).toBeCloseTo(PAPER_OPTIONS[paper].widthPt, 3);
      expect(size.height).toBeCloseTo(PAPER_OPTIONS[paper].heightPt, 3);
  });

  it("genera Word con estilos, márgenes, firmas y campos de página", () => {
    const files = unzipSync(buildContractDocx(contract, "letter"));
    const document = strFromU8(files["word/document.xml"]!);
    const incompleteFiles = unzipSync(buildContractDocx(buildContratoCorretaje({}), "letter"));
    const incompleteDocument = strFromU8(incompleteFiles["word/document.xml"]!);
    const styles = strFromU8(files["word/styles.xml"]!);
    const footer = strFromU8(files["word/footer1.xml"]!);
    expect(document).toContain('<w:pgSz w:w="12240" w:h="15840"/>');
    expect(document).toContain('<w:pgMar w:top="1417" w:right="1701" w:bottom="1417" w:left="1701"');
    expect(document).toContain("<w:tblBorders>");
    expect(incompleteDocument).toContain("[PENDIENTE:");
    expect(styles).toContain('w:ascii="Arial"');
    expect(styles).toContain('w:line="360"');
    expect(footer).toContain('w:instr="PAGE"');
    expect(footer).toContain('w:instr="NUMPAGES"');
    expect(footer).toContain("Página ");
  });
});
