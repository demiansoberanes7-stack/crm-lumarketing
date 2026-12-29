import { describe, expect, it } from "vitest";
import { shiftIndex, videoAtoms, videoSeconds } from "@/lib/video-file";

const atom = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
};
const words = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, at) => out.writeUInt32BE(value, at * 4));
  return out;
};
const index = (offset: number) => atom("moov", atom("mvhd", words(0, 0, 0, 600, 3000)), atom("trak", atom("mdia", atom("minf", atom("stbl", atom("stco", words(0, 1, offset)))))));
const reader = (file: Buffer) => async (at: number, length: number) => new Uint8Array(file.subarray(at, at + length));

describe("archivo de video", () => {
  const file = Buffer.concat([atom("ftyp", Buffer.from("isom")), atom("mdat", Buffer.from("datos")), index(20)]);

  it("encuentra sus piezas y su duración", async () => {
    expect((await videoAtoms(reader(file), file.length))?.map((item) => item.type)).toEqual(["ftyp", "mdat", "moov"]);
    expect(videoSeconds(index(20))).toBe(5);
  });

  it("recorre las posiciones del índice sin tocar el original", () => {
    const original = index(20);
    const moved = Buffer.from(shiftIndex(original, 100)!);
    expect(moved.readUInt32BE(moved.indexOf("stco") + 12)).toBe(120);
    expect(original.readUInt32BE(original.indexOf("stco") + 12)).toBe(20);
    expect(shiftIndex(index(0xffffffff), 100)).toBeNull();
  });

  it("rechaza lo cortado, lo ajeno y los tamaños imposibles", async () => {
    for (const bad of [file.subarray(0, file.length - 3), Buffer.from("<html>no</html>"), Buffer.concat([atom("ftyp"), words(2, 0)]), atom("ftyp")]) {
      expect(await videoAtoms(reader(bad), bad.length)).toBeNull();
    }
    expect(videoSeconds(atom("moov", atom("mvhd", words(0))))).toBeNull();
  });
});
