import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { sniffProductImage } from "@/lib/product-images";
import { acceptsWebp, optimizedWebpStoragePath, readOptimizedWebp, writeOptimizedWebp } from "@/server/media-optimization";

describe("WebP sidecars de media", () => {
  it("respeta negociación Accept y q=0", () => {
    expect(acceptsWebp("image/avif,image/webp,*/*")).toBe(true);
    expect(acceptsWebp("image/webp;q=0")).toBe(false);
    expect(acceptsWebp("image/png,*/*")).toBe(false);
  });

  it("crea un sidecar de navegador y conserva el original", async () => {
    const root = mkdtempSync(join(tmpdir(), "crm-webp-"));
    process.env.MEDIA_DIR = root;
    const org = "org_webp_test";
    const directory = join(root, org, "catalog");
    mkdirSync(directory, { recursive: true });
    const original = await sharp({
      create: { width: 320, height: 240, channels: 4, background: { r: 40, g: 100, b: 180, alpha: 1 } },
    }).png().toBuffer();
    const storagePath = "catalog/image.png";
    const originalPath = join(root, org, storagePath);
    writeFileSync(originalPath, original);

    const result = await writeOptimizedWebp(org, storagePath, original);
    expect(result?.storagePath).toBe(optimizedWebpStoragePath(storagePath));
    expect(result?.bytes).toBeLessThan(original.length);
    expect(result?.width).toBe(320);
    expect(result?.height).toBe(240);
    expect(existsSync(originalPath)).toBe(true);
    expect(readFileSync(originalPath)).toEqual(original);
    const webp = await readOptimizedWebp(org, storagePath);
    expect(sniffProductImage(webp!)?.mime).toBe("image/webp");
  });

  it("ignora documentos que no son imágenes", async () => {
    const root = mkdtempSync(join(tmpdir(), "crm-webp-doc-"));
    process.env.MEDIA_DIR = root;
    mkdirSync(join(root, "org_webp_test"), { recursive: true });
    expect(await writeOptimizedWebp("org_webp_test", "file.pdf", Buffer.from("%PDF-1.7"))).toBeNull();
  });
});
