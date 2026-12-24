import { describe, expect, it } from "vitest";
import { encodeWav, supportsVoiceNotes, webmOpusToOgg } from "@/lib/voice-note/encode";
import { detectAudioFormat } from "@/server/voice/audio-format";
import { validateVoiceNote } from "@/server/whatsapp/media";

const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const element = (id: number[], body: number[]) => [...id, 0x40 | (body.length >> 8), body.length & 0xff, ...body];
const opusHead = [...new TextEncoder().encode("OpusHead"), 1, 2, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0];
/** TOC 0x08 = SILK de 20 ms, un solo cuadro: 960 muestras. */
const packet = (length: number) => [0x08, ...new Array<number>(length - 1).fill(7)];

/** Como lo entrega MediaRecorder: segmento y grupos sin tamaño declarado. */
function webm(packets: number[][]): Uint8Array {
  return Uint8Array.from([
    ...element([0x1a, 0x45, 0xdf, 0xa3], [0x42, 0x86, 0x81, 1]),
    0x18, 0x53, 0x80, 0x67, ...UNKNOWN,
    ...element([0x16, 0x54, 0xae, 0x6b], element([0xae], element([0x63, 0xa2], opusHead))),
    0x1f, 0x43, 0xb6, 0x75, ...UNKNOWN,
    ...element([0xe7], [0]),
    ...packets.flatMap((body) => element([0xa3], [0x81, 0, 0, 0x80, ...body])),
  ]);
}

function pages(ogg: Uint8Array) {
  const view = new DataView(ogg.buffer);
  const out: { flags: number; granule: number; sequence: number; packets: number; body: Uint8Array }[] = [];
  for (let pos = 0; pos < ogg.length; ) {
    const lacing = ogg.subarray(pos + 27, pos + 27 + ogg[pos + 26]!);
    const start = pos + 27 + lacing.length;
    const size = lacing.reduce((n, value) => n + value, 0);
    out.push({
      flags: ogg[pos + 5]!,
      granule: Number(view.getBigInt64(pos + 6, true)),
      sequence: view.getUint32(pos + 18, true),
      packets: lacing.filter((value) => value < 255).length,
      body: ogg.subarray(start, start + size),
    });
    pos = start + size;
  }
  return out;
}

describe("nota de voz saliente", () => {
  it("cambia el envase de WebM a OGG sin perder paquetes y lo declara mono", () => {
    const source = Array.from({ length: 300 }, (_, i) => packet(i === 5 ? 255 : 60));
    const ogg = webmOpusToOgg(webm(source));
    expect(detectAudioFormat(ogg)?.mimeType).toBe("audio/ogg");
    const list = pages(ogg);
    expect(list.map((page) => page.sequence)).toEqual(list.map((_, i) => i));
    expect(list[0]).toMatchObject({ flags: 2, granule: 0 });
    expect(list[0]!.body[9]).toBe(1);
    expect(new TextDecoder().decode(list[1]!.body.subarray(0, 8))).toBe("OpusTags");
    expect(list.slice(2).reduce((n, page) => n + page.packets, 0)).toBe(300);
    expect(list.at(-1)).toMatchObject({ flags: 4, granule: 0x138 + 300 * 960 });
  });

  it("rechaza lo que no es una grabación Opus completa", () => {
    expect(() => webmOpusToOgg(webm([]))).toThrow();
    expect(() => webmOpusToOgg(webm([packet(60)]).subarray(0, -10))).toThrow();
    expect(() => webmOpusToOgg(new TextEncoder().encode("<html>no es audio</html>"))).toThrow();
  });

  it("escribe un WAV mono de 16 bits y recorta los picos", () => {
    const wav = encodeWav(Float32Array.from([0, 1, -1, 3]), 16_000);
    const view = new DataView(wav.buffer);
    expect(detectAudioFormat(wav)?.mimeType).toBe("audio/wav");
    expect([view.getUint16(22, true), view.getUint32(24, true), view.getUint32(40, true)]).toEqual([1, 16_000, 8]);
    expect([44, 46, 48, 50].map((at) => view.getInt16(at, true))).toEqual([0, 32767, -32767, 32767]);
  });

  it("cada canal recibe solo lo que acepta, por contenido y no por nombre", () => {
    const wav = encodeWav(new Float32Array(10), 16_000);
    const ogg = webmOpusToOgg(webm([packet(60)]));
    expect(validateVoiceNote(wav, "instagram")).toBe("audio/wav");
    expect(validateVoiceNote(wav, "messenger")).toBe("audio/wav");
    expect(validateVoiceNote(ogg, "whatsapp")).toBe("audio/ogg");
    expect(() => validateVoiceNote(wav, "whatsapp")).toThrow();
    expect(() => validateVoiceNote(ogg, "instagram")).toThrow();
    expect(() => validateVoiceNote(new TextEncoder().encode("<script>"), "messenger")).toThrow();
    const large = new Uint8Array(16 * 1024 * 1024 + 1);
    large.set(wav);
    expect(() => validateVoiceNote(large, "messenger")).toThrow(/16 MB/);
  });

  it("TikTok y las respuestas públicas no ofrecen micrófono", () => {
    expect(["whatsapp", "instagram", "messenger"].every(supportsVoiceNotes)).toBe(true);
    expect(["tiktok", "comments", "google_business", "webchat"].some(supportsVoiceNotes)).toBe(false);
  });
});
