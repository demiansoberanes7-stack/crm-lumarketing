import { describe, expect, it } from "vitest";
import {
  DOCUMENT_MIMES,
  MAX_DOCUMENT_BYTES,
  canPreviewDocument,
  documentExtension,
  formatBytes,
  isDocumentCategory,
  isDocumentStatus,
  normalizeDocumentName,
  validateDocumentFile,
  validateDocumentSelection,
} from "@/lib/expedientes-documentos";

function pngHeader(width = 2, height = 3): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

function jpegHeader(): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
}

function pdfDocument(): Uint8Array {
  return new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
}

describe("validación privada de documentos de expediente", () => {
  it("reconoce PDF, JPEG y PNG por su firma real", () => {
    expect(validateDocumentFile(pdfDocument(), "contrato.pdf")).toEqual({
      ok: true,
      mimeType: "application/pdf",
      extension: "pdf",
    });
    expect(validateDocumentFile(jpegHeader(), "identificacion.JPG")).toEqual({
      ok: true,
      mimeType: "image/jpeg",
      extension: "jpg",
    });
    expect(validateDocumentFile(pngHeader(), "comprobante.png")).toEqual({
      ok: true,
      mimeType: "image/png",
      extension: "png",
    });
  });

  it("rechaza una extensión permitida con contenido ajeno", () => {
    const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    expect(validateDocumentFile(html, "supuesta.png")).toMatchObject({ ok: false, code: "unsupported_content" });
    expect(validateDocumentFile(pngHeader(), "renombre.pdf")).toMatchObject({ ok: false, code: "unsupported_content" });
    expect(validateDocumentFile(jpegHeader(), "archivo.webp")).toMatchObject({ ok: false, code: "invalid_extension" });
  });

  it("rechaza SVG, archivos vacíos y archivos mayores de 15 MiB", () => {
    const svg = new TextEncoder().encode("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>");
    expect(validateDocumentFile(svg, "imagen.svg")).toMatchObject({ ok: false, code: "invalid_extension" });
    expect(validateDocumentFile(new Uint8Array(), "vacio.pdf")).toMatchObject({ ok: false, code: "invalid_size" });
    expect(validateDocumentFile(new Uint8Array(MAX_DOCUMENT_BYTES + 1), "grande.pdf")).toMatchObject({ ok: false, code: "invalid_size" });
  });

  it("la selección inmediata valida nombre y tamaño antes de leer el archivo", () => {
    expect(validateDocumentSelection({ name: "vigente.pdf", size: 1024 })).toMatchObject({ ok: true, mimeType: "application/pdf" });
    expect(validateDocumentSelection({ name: "sin-extension", size: 1024 })).toMatchObject({ ok: false, code: "invalid_extension" });
    expect(validateDocumentSelection({ name: "foto.png", size: 0 })).toMatchObject({ ok: false, code: "invalid_size" });
    expect(validateDocumentSelection({ name: "foto.png", size: MAX_DOCUMENT_BYTES + 1 })).toMatchObject({ ok: false, code: "invalid_size" });
  });

  it("sólo permite vista previa inline de JPEG y PNG", () => {
    expect(DOCUMENT_MIMES).toEqual(["application/pdf", "image/jpeg", "image/png"]);
    expect(canPreviewDocument("image/jpeg")).toBe(true);
    expect(canPreviewDocument("image/png")).toBe(true);
    expect(canPreviewDocument("application/pdf")).toBe(false);
    expect(canPreviewDocument("image/svg+xml")).toBe(false);
  });

  it("normaliza nombres sin conservar caracteres de control", () => {
    expect(documentExtension("Contrato Final.PDF")).toBe("pdf");
    expect(documentExtension("archivo")).toBe("");
    expect(normalizeDocumentName("  Contrato\u0000\n  firmado   ")).toBe("Contrato firmado");
    expect(normalizeDocumentName("x".repeat(300))).toHaveLength(255);
    expect(normalizeDocumentName("   ")).toBe("");
  });

  it("muestra tamaños reales sin inventar valores", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(15 * 1024 * 1024)).toBe("15.0 MB");
    expect(formatBytes(Number.NaN)).toBe("0 B");
  });

  it("acepta únicamente categorías y estados canónicos", () => {
    expect(isDocumentCategory("escritura")).toBe(true);
    expect(isDocumentCategory("factura")).toBe(false);
    expect(isDocumentStatus("en_revision")).toBe(true);
    expect(isDocumentStatus("aprobada")).toBe(false);
  });
});
