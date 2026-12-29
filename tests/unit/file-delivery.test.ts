import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ getDb: vi.fn(), schema: await vi.importActual("@/lib/db/schema") }));

import { contentDisposition } from "@/server/media-path";
import { pickFile, streamFile } from "@/server/files/serve";
import { documentPhoto, ensureVariant, variantStoragePath } from "@/server/files/variants";
import { fileCategory, fileSha256 } from "@/server/files/registry";
import { isPublicMediaPath } from "@/server/media-path";

const ORG = "org-archivos";
let root = "";
const previous = process.env.MEDIA_DIR;
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const request = (query = "", headers: Record<string, string> = { accept: "image/avif,image/webp,*/*" }) => new Request(`http://localhost/archivo${query}`, { headers });
const deliver = async (req: Request, path: string, mime: string) => (await streamFile(req, ORG, (await pickFile(ORG, path, mime, req))!, {}))!;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "archivos-"));
  process.env.MEDIA_DIR = root;
  mkdirSync(join(root, ORG, "catalog"), { recursive: true });
  // Foto de teléfono: 3000 × 2000 en el archivo, girada 90° por su marca EXIF.
  writeFileSync(join(root, ORG, "catalog", "foto.jpg"), await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#3366aa" } }).jpeg().withMetadata({ orientation: 6 }).toBuffer());
  writeFileSync(join(root, ORG, "grande"), randomBytes(3 * 1024 * 1024 + 17));
  writeFileSync(join(root, ORG, "danado"), "esto no es una imagen");
});
afterAll(() => {
  if (previous === undefined) delete process.env.MEDIA_DIR; else process.env.MEDIA_DIR = previous;
  rmSync(root, { recursive: true, force: true });
});

describe("originales", () => {
  it("descargar devuelve los mismos bytes aunque el navegador acepte WebP y ya exista la versión ligera", async () => {
    await ensureVariant(ORG, "catalog/foto.jpg", "preview");
    const original = readFileSync(join(root, ORG, "catalog", "foto.jpg"));
    const response = await deliver(request("?download=1&v=thumb"), "catalog/foto.jpg", "image/jpeg");
    expect(sha(new Uint8Array(await response.arrayBuffer()))).toBe(sha(original));
    expect(response.headers.get("content-length")).toBe(String(original.length));
  });

  it("un archivo grande sale por partes, completo y con varias descargas a la vez", async () => {
    const original = readFileSync(join(root, ORG, "grande"));
    const copies = await Promise.all(Array.from({ length: 8 }, async () => sha(new Uint8Array(await (await deliver(request(), "grande", "application/pdf")).arrayBuffer()))));
    expect(new Set(copies)).toEqual(new Set([sha(original)]));
    expect(await fileSha256(join(root, ORG, "grande"))).toBe(sha(original));
  });

  it("entrega rangos, 416 fuera del archivo y 304 si no cambió", async () => {
    const original = readFileSync(join(root, ORG, "grande"));
    const part = await deliver(request("", { range: "bytes=1000-300999" }), "grande", "video/mp4");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 1000-300999/${original.length}`);
    expect(Buffer.from(await part.arrayBuffer()).equals(original.subarray(1000, 301000))).toBe(true);
    expect((await deliver(request("", { range: "bytes=99999999-" }), "grande", "video/mp4")).status).toBe(416);
    const again = await deliver(request("", { "if-none-match": part.headers.get("etag")! }), "grande", "video/mp4");
    expect(again.status).toBe(304);
    expect((await again.arrayBuffer()).byteLength).toBe(0);
  });
});

describe("versiones para mostrar", () => {
  it("la miniatura es ligera, sale derecha y no toca el original", async () => {
    const path = join(root, ORG, "catalog", "foto.jpg");
    const before = [sha(readFileSync(path)), statSync(path).mtimeMs];
    const response = await deliver(request("?v=thumb"), "catalog/foto.jpg", "image/jpeg");
    expect(response.headers.get("etag")).toMatch(/^"m/);
    const info = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect([info.format, info.width, info.height]).toEqual(["webp", 240, 360]);
    expect([sha(readFileSync(path)), statSync(path).mtimeMs]).toEqual(before);
  });

  it("quien no lee WebP recibe el original", async () => {
    const response = await deliver(request("?v=thumb", { accept: "image/jpeg" }), "catalog/foto.jpg", "image/jpeg");
    expect(sha(new Uint8Array(await response.arrayBuffer()))).toBe(sha(readFileSync(join(root, ORG, "catalog", "foto.jpg"))));
  });

  it("los PDF y envíos usan un JPEG derecho de 1600 px", async () => {
    const photo = await documentPhoto(ORG, "catalog/foto.jpg", "image/jpeg");
    const info = await sharp(photo!.data).metadata();
    expect([photo!.mimeType, info.format, info.width, info.height, info.orientation]).toEqual(["image/jpeg", "jpeg", 1067, 1600, undefined]);
  });

  it("un archivo dañado se entrega tal cual, sin fallar", async () => {
    expect(await ensureVariant(ORG, "danado", "thumb")).toBeNull();
    expect(await (await deliver(request("?v=thumb"), "danado", "image/jpeg")).text()).toBe("esto no es una imagen");
  });

  it("veinte peticiones iguales a la vez crean un solo archivo", async () => {
    rmSync(join(root, ORG, "derived"), { recursive: true, force: true });
    const paths = await Promise.all(Array.from({ length: 20 }, () => ensureVariant(ORG, "catalog/foto.jpg", "thumb")));
    expect(new Set(paths).size).toBe(1);
    expect(paths[0]).toContain(variantStoragePath("catalog/foto.jpg", "thumb"));
  });

  it("las versiones de archivos privados no se sirven sin sesión", () => {
    expect(isPublicMediaPath(["derived", "thumb", "med_1.webp"])).toBe(false);
  });
});

describe("nombres", () => {
  it("conserva acentos, ñ y emoji, y no deja colar cabeceras", () => {
    const header = contentDisposition("attachment", "Escritura Peña (final) 🏠.pdf");
    expect(decodeURIComponent(header.split("filename*=UTF-8''")[1]!)).toBe("Escritura Peña (final) 🏠.pdf");
    expect(contentDisposition("inline", 'a"\r\nX-Mala: 1.pdf')).not.toMatch(/[\r\n]/);
    expect(contentDisposition("inline", "../../etc/passwd")).not.toContain("/etc");
  });

  it("clasifica cada archivo por su carpeta", () => {
    expect(["logo-1.png", "med_1", "catalog/a.jpg", "expedientes/b.pdf", "contacts/notes/c/d.jpg"].map(fileCategory)).toEqual(["marca", "chat", "catalogo", "expedientes", "notas"]);
  });
});
