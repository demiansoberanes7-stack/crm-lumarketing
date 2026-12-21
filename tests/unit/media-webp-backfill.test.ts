import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { sniffProductImage } from "@/lib/product-images";

const script = join(import.meta.dirname, "../../scripts/backfill-media-webp.mjs");

describe("backfill-media-webp CLI", () => {
  it("dry-run reports a resumable page without writing files", async () => {
    const root = mkdtempSync(join(tmpdir(), "crm-webp-backfill-dry-"));
    try {
      const org = join(root, "org_test", "catalog");
      mkdirSync(org, { recursive: true });
      const original = await sharp({
        create: { width: 64, height: 64, channels: 3, background: { r: 10, g: 20, b: 30 } },
      }).png().toBuffer();
      const source = join(org, "test.png");
      writeFileSync(source, original);

      const output = execFileSync(process.execPath, [script, "--limit=1"], {
        encoding: "utf8",
        env: { ...process.env, MEDIA_DIR: root },
      });
      const report = JSON.parse(output) as { mode: string; candidates: number; written: number; nextAfter: string | null };
      expect(report).toMatchObject({ mode: "dry-run", candidates: 1, written: 0, nextAfter: null });
      expect(existsSync(`${source}.optimized.webp`)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("apply creates a WebP sidecar and leaves the original byte-identical", async () => {
    const root = mkdtempSync(join(tmpdir(), "crm-webp-backfill-apply-"));
    try {
      const org = join(root, "org_test", "advisor");
      mkdirSync(org, { recursive: true });
      const original = await sharp({
        create: { width: 128, height: 96, channels: 4, background: { r: 200, g: 80, b: 10, alpha: 1 } },
      }).png().toBuffer();
      const source = join(org, "photo.png");
      writeFileSync(source, original);

      const output = execFileSync(process.execPath, [script, "--apply", "--limit=1"], {
        encoding: "utf8",
        env: { ...process.env, MEDIA_DIR: root },
      });
      const report = JSON.parse(output) as { mode: string; written: number; failed: number };
      expect(report).toMatchObject({ mode: "apply", written: 1, failed: 0 });
      expect(readFileSync(source)).toEqual(original);
      expect(sniffProductImage(readFileSync(`${source}.optimized.webp`))?.mime).toBe("image/webp");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
