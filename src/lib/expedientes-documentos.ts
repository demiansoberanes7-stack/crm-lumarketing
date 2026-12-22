import { sniffProductImage } from "@/lib/product-images";

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;
export const DOCUMENT_MIMES = ["application/pdf", "image/jpeg", "image/png"] as const;
export type DocumentMime = (typeof DOCUMENT_MIMES)[number];

const EXTENSIONS: Record<DocumentMime, readonly string[]> = {
  "application/pdf": ["pdf"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
};

export type DocumentCategory = "contrato" | "identificacion" | "comprobante" | "escritura" | "adicional";
export type DocumentStatus = "pendiente" | "en_revision" | "aprobado" | "rechazado";

export const DOCUMENT_CATEGORIES: readonly DocumentCategory[] = [
  "contrato",
  "identificacion",
  "comprobante",
  "escritura",
  "adicional",
];

export function isDocumentCategory(value: string): value is DocumentCategory {
  return (DOCUMENT_CATEGORIES as readonly string[]).includes(value);
}

export function isDocumentStatus(value: string): value is DocumentStatus {
  return ["pendiente", "en_revision", "aprobado", "rechazado"].includes(value);
}

export function documentExtension(fileName: string): string {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(fileName.trim());
  return match?.[1]?.toLowerCase() ?? "";
}

export function normalizeDocumentName(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 255);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type DocumentValidation =
  | { ok: true; mimeType: DocumentMime; extension: string }
  | { ok: false; code: "invalid_extension" | "invalid_size" | "unsupported_content"; message: string };

/**
 * El nombre y el tamaño se comprueban antes de leer el archivo. El tipo real se
 * determina por firma de bytes; el `Content-Type` del navegador nunca decide.
 */
export function validateDocumentFile(
  bytes: Uint8Array,
  fileName: string,
): DocumentValidation {
  const extension = documentExtension(fileName);
  if (!["pdf", "jpg", "jpeg", "png"].includes(extension)) {
    return { ok: false, code: "invalid_extension", message: "El archivo debe tener extensión PDF, JPG o PNG." };
  }
  if (bytes.length === 0 || bytes.length > MAX_DOCUMENT_BYTES) {
    return { ok: false, code: "invalid_size", message: "El archivo debe pesar entre 1 byte y 15 MiB." };
  }

  let mimeType: DocumentMime | null = null;
  const pdfSignature = [0x25, 0x50, 0x44, 0x46, 0x2d];
  const isPdf = pdfSignature.every((byte, index) => bytes[index] === byte);
  if (isPdf) {
    mimeType = "application/pdf";
  } else {
    const image = sniffProductImage(bytes);
    if (image?.mime === "image/jpeg" || image?.mime === "image/png") {
      mimeType = image.mime;
    }
  }

  if (!mimeType || !EXTENSIONS[mimeType].includes(extension)) {
    return {
      ok: false,
      code: "unsupported_content",
      message: "El contenido no coincide con una extensión PDF, JPG o PNG permitida.",
    };
  }
  return { ok: true, mimeType, extension };
}

/** Validación inmediata del selector, sin cargar todavía el archivo en memoria. */
export function validateDocumentSelection(file: Pick<File, "name" | "size">): DocumentValidation {
  const extension = documentExtension(file.name);
  if (!["pdf", "jpg", "jpeg", "png"].includes(extension)) {
    return { ok: false, code: "invalid_extension", message: "Selecciona un archivo PDF, JPG o PNG." };
  }
  if (file.size === 0 || file.size > MAX_DOCUMENT_BYTES) {
    return { ok: false, code: "invalid_size", message: "El archivo debe pesar entre 1 byte y 15 MiB." };
  }
  const mimeType: DocumentMime = extension === "pdf"
    ? "application/pdf"
    : extension === "png"
      ? "image/png"
      : "image/jpeg";
  return { ok: true, mimeType, extension };
}

export function canPreviewDocument(mimeType: string): boolean {
  return mimeType === "image/jpeg" || mimeType === "image/png";
}
