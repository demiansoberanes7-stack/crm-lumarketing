#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import { readdir, rename, rm, stat, writeFile, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import sharp from "sharp";

const MAX_INPUT_BYTES = 32 * 1024 * 1024;
const MAX_INPUT_PIXELS = 16_000_000;
const MAX_SIDE = 2_560;
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".gif", ".svg", ".avif", ".heic", ".heif", ".tif", ".tiff", ".bmp"]);

function positiveInteger(raw, fallback, name) {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 2_000) {
    throw new Error(`${name} debe ser un entero entre 1 y 2000`);
  }
  return value;
}

async function collectImages(root, directory, output) {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectImages(root, absolutePath, output);
      continue;
    }
    if (!entry.isFile() || entry.name.endsWith(".optimized.webp")) continue;
    const extension = entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(extension)) continue;
    output.push({
      absolutePath,
      relativePath: relative(root, absolutePath).split("\\").join("/"),
      sidecarPath: `${absolutePath}.optimized.webp`,
    });
  }
}

async function main() {
  const root = resolve(process.env.MEDIA_DIR ?? "/data/media");
  const apply = process.argv.includes("--apply");
  const args = process.argv.slice(2);
  const limitArg = args.find((arg) => arg.startsWith("--limit="))?.slice("--limit=".length);
  const after = args.find((arg) => arg.startsWith("--after="))?.slice("--after=".length) ?? "";
  const limit = positiveInteger(limitArg, 100, "--limit");
  const images = [];
  await collectImages(root, root, images);
  const pending = images.filter((image) => image.relativePath > after)
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  const batch = [];
  for (const image of pending) {
    try {
      await stat(image.sidecarPath);
    } catch {
      batch.push(image);
      if (batch.length === limit + 1) break;
    }
  }
  const hasMore = batch.length > limit;
  const selected = hasMore ? batch.slice(0, limit) : batch;
  const results = { candidates: selected.length, written: 0, skipped: 0, failed: 0 };
  if (apply) {
    for (const image of selected) {
      try {
        const info = await stat(image.absolutePath);
        if (info.size === 0 || info.size > MAX_INPUT_BYTES) {
          results.skipped += 1;
          continue;
        }
        const input = await readFile(image.absolutePath);
        const pipeline = sharp(input, { animated: true, failOn: "error", limitInputPixels: MAX_INPUT_PIXELS });
        const metadata = await pipeline.metadata();
        if (!metadata.format || !["jpeg", "png", "gif", "svg", "avif", "heif", "tiff", "bmp"].includes(metadata.format)) {
          results.skipped += 1;
          continue;
        }
        const { data } = await pipeline
          .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
          .webp({ quality: 84, alphaQuality: 90, effort: 4, smartSubsample: true })
          .toBuffer({ resolveWithObject: true });
        if (data.byteLength === 0) {
          results.failed += 1;
          continue;
        }
        const temporary = `${image.sidecarPath}.${randomUUID()}.tmp`;
        try {
          await writeFile(temporary, data, { flag: "wx", mode: 0o600 });
          await rename(temporary, image.sidecarPath);
        } finally {
          await rm(temporary, { force: true }).catch(() => undefined);
        }
        results.written += 1;
      } catch {
        results.failed += 1;
      }
    }
  }
  process.stdout.write(`${JSON.stringify({
    mode: apply ? "apply" : "dry-run",
    mediaDirectory: root,
    limit,
    after: after || null,
    nextAfter: hasMore ? selected.at(-1)?.relativePath ?? null : null,
    ...results,
    originalsPreserved: true,
  }, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
