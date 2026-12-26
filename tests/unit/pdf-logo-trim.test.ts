import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tryLoadLogo } from "@/server/documents/pdf";

afterEach(() => vi.unstubAllEnvs());

describe("logo de los PDF", () => {
  async function load(image: Buffer) {
    const root = mkdtempSync(join(tmpdir(), "logo-"));
    mkdirSync(join(root, "org1"));
    writeFileSync(join(root, "org1", "logo-a.png"), image);
    vi.stubEnv("MEDIA_DIR", root);
    const logo = await tryLoadLogo("/api/media/public/org1/logo-a.png", "org1");
    return sharp(logo!.data).metadata();
  }

  it("quita el margen vacío para que la marca ocupe su espacio", async () => {
    const mark = await sharp({ create: { width: 200, height: 60, channels: 4, background: "#1e3a5f" } }).png().toBuffer();
    const padded = await sharp({ create: { width: 800, height: 800, channels: 4, background: "#ffffff" } }).composite([{ input: mark }]).png().toBuffer();
    expect(await load(padded)).toMatchObject({ width: 208, height: 68 });
  });

  it("un logo de un solo color no se pierde", async () => {
    const plain = await sharp({ create: { width: 50, height: 40, channels: 3, background: "#1e3a5f" } }).png().toBuffer();
    expect((await load(plain)).width).toBeGreaterThan(0);
  });
});
