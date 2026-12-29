import { copyFile, mkdir, open, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { newId } from "@/lib/db/ids";
import { SOCIAL_LIMITS } from "@/lib/social-posts";
import { shiftIndex, videoAtoms, videoSeconds } from "@/lib/video-file";
import { resolveMediaFile } from "@/server/media-path";
import { SOCIAL_DIR } from "./media";

type Stored = { file: string } | { problem: "too_large" | "invalid" | "duration" };

/** Guarda el video por partes, sin cargarlo en memoria, y deja su índice al principio. */
export async function storeSocialVideo(organizationId: string, body: ReadableStream<Uint8Array>): Promise<Stored> {
  const id = newId("socialVideo");
  const temporary = resolveMediaFile(organizationId, SOCIAL_DIR, `${id}.part`)!;
  await mkdir(dirname(temporary), { recursive: true });
  const reader = body.getReader();
  try {
    const out = await open(temporary, "wx");
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > SOCIAL_LIMITS.videoBytes) {
          await reader.cancel().catch(() => undefined);
          return { problem: "too_large" };
        }
        // `write` puede escribir menos de lo pedido.
        for (let at = 0; at < value.byteLength;) at += (await out.write(value, at)).bytesWritten;
      }
    } finally {
      await out.close();
    }
    return await finish(organizationId, id, temporary, size);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function finish(organizationId: string, id: string, temporary: string, size: number): Promise<Stored> {
  const source = await open(temporary, "r");
  try {
    const read = async (position: number, length: number) => {
      const bytes = new Uint8Array(length);
      const { bytesRead } = await source.read(bytes, 0, length, position);
      return bytes.subarray(0, bytesRead);
    };
    const atoms = await videoAtoms(read, size);
    const index = atoms?.find((atom) => atom.type === "moov");
    if (!atoms || !index) return { problem: "invalid" };
    const moov = await read(index.start, index.size);
    const seconds = videoSeconds(moov);
    if (seconds === null) return { problem: "invalid" };
    if (seconds < SOCIAL_LIMITS.videoMinSeconds || seconds > SOCIAL_LIMITS.videoMaxSeconds) return { problem: "duration" };
    const brand = new TextDecoder().decode(await read(8, 4));
    const file = `${id}.${brand === "qt  " ? "mov" : "mp4"}`;
    const target = resolveMediaFile(organizationId, SOCIAL_DIR, file)!;
    const data = atoms.find((atom) => atom.type === "mdat")!;
    const moved = index.start > data.start ? shiftIndex(moov, index.size) : null;
    if (index.start > data.start && !moved) return { problem: "invalid" };
    if (!moved) {
      await rename(temporary, target);
      return { file };
    }
    const partial = `${temporary}.2`;
    const out = await open(partial, "wx");
    try {
      const write = async (bytes: Uint8Array) => { for (let at = 0; at < bytes.byteLength;) at += (await out.write(bytes, at)).bytesWritten; };
      const copy = async (start: number, end: number) => {
        for (let at = start; at < end;) {
          const bytes = await read(at, Math.min(1024 * 1024, end - at));
          if (bytes.byteLength === 0) throw new Error("El video quedó incompleto");
          await write(bytes);
          at += bytes.byteLength;
        }
      };
      await copy(0, data.start);
      await write(moved);
      await copy(data.start, index.start);
      await copy(index.start + index.size, size);
      await out.close();
      await rename(partial, target);
    } catch (error) {
      await out.close().catch(() => undefined);
      await rm(partial, { force: true });
      throw error;
    }
    return { file };
  } finally {
    await source.close();
  }
}

/** Copia propia para otra publicación; `null` si el archivo ya no está. */
export async function duplicateSocialVideo(organizationId: string, file: string): Promise<string | null> {
  const copy = `${newId("socialVideo")}.${file.split(".").pop()}`;
  const from = resolveMediaFile(organizationId, SOCIAL_DIR, file);
  return from ? copyFile(from, resolveMediaFile(organizationId, SOCIAL_DIR, copy)!).then(() => copy, () => null) : null;
}
