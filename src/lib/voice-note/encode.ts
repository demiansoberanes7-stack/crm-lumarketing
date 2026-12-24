/**
 * Audio grabado en el navegador → formato que acepta cada red.
 *
 * El hosting no trae ffmpeg, así que se convierte en el teléfono o la
 * computadora de quien graba. Instagram y Messenger piden WAV o M4A; la nota de
 * voz de WhatsApp exige OGG con Opus, y Chrome graba ese mismo Opus pero dentro
 * de WebM: basta con cambiarle el envase, sin recodificar.
 */

/** Canales que aceptan una nota de voz saliente. TikTok no la admite por API. */
const VOICE_NOTE_CHANNELS = ["whatsapp", "instagram", "messenger"];
export function supportsVoiceNotes(channel: string): boolean {
  return VOICE_NOTE_CHANNELS.includes(channel);
}

/** WAV mono de 16 bits: el único formato que cualquier navegador puede producir. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(out.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) out[offset + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((value, i) => {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, value)) * 32767), true);
  });
  return out;
}

/** Contenedores de WebM en los que se entra; lo demás se salta por su tamaño. */
const CONTAINERS = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0xa0]);
const CODEC_PRIVATE = 0x63a2;
const SIMPLE_BLOCK = 0xa3;
const BLOCK = 0xa1;

/** Paquetes Opus y cabecera `OpusHead` de un WebM de una sola pista. */
function readWebm(data: Uint8Array): { head: Uint8Array; packets: Uint8Array[] } {
  let pos = 0;
  /** Entero de longitud variable de EBML. El id conserva su bit marcador. */
  const vint = (keepMarker: boolean): number => {
    const first = data[pos] ?? 0;
    const length = Math.clz32(first) - 23;
    if (length > 8 || pos + length > data.length) throw new Error("WebM incompleto");
    let value = keepMarker ? first : first & (0xff >> length);
    for (let i = 1; i < length; i++) value = value * 256 + data[pos + i]!;
    pos += length;
    return value;
  };

  let head: Uint8Array | null = null;
  const packets: Uint8Array[] = [];
  while (pos < data.length) {
    const id = vint(true);
    const size = vint(false);
    // Los contenedores de MediaRecorder no declaran tamaño: se recorren de corrido.
    if (CONTAINERS.has(id)) continue;
    if (pos + size > data.length) throw new Error("WebM incompleto");
    const body = data.subarray(pos, pos + size);
    pos += size;
    if (id === CODEC_PRIVATE) head = body;
    if (id === SIMPLE_BLOCK || id === BLOCK) {
      // Pista (1 byte), tiempo (2), banderas (1). Sin agrupar: un paquete por bloque.
      if ((body[3]! & 0x06) !== 0) throw new Error("WebM con paquetes agrupados");
      if (body.length > 4) packets.push(body.subarray(4));
    }
  }
  if (!head || head.length < 19 || String.fromCharCode(...head.subarray(0, 8)) !== "OpusHead") {
    throw new Error("El WebM no trae audio Opus");
  }
  if (packets.length === 0) throw new Error("El WebM no trae sonido");
  return { head, packets };
}

/** Muestras (a 48 kHz) de un paquete Opus, según su primer byte (RFC 6716 §3.1). */
function opusSamples(packet: Uint8Array): number {
  const toc = packet[0]!;
  const config = toc >> 3;
  const frame =
    config < 12 ? [480, 960, 1920, 2880][config & 3]!
    : config < 16 ? [480, 960][config & 1]!
    : [120, 240, 480, 960][config & 3]!;
  const code = toc & 3;
  return frame * (code === 0 ? 1 : code === 3 ? (packet[1] ?? 0) & 0x3f : 2);
}

const CRC = Array.from({ length: 256 }, (_, i) => {
  let r = i << 24;
  for (let bit = 0; bit < 8; bit++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r;
});

/** WebM/Opus → OGG/Opus mono (RFC 7845), sin recodificar. */
export function webmOpusToOgg(data: Uint8Array): Uint8Array<ArrayBuffer> {
  const { head, packets } = readWebm(data);
  const opusHead = head.slice(0, 19);
  // WhatsApp solo admite mono. El decodificador mezcla si un paquete es estéreo.
  opusHead[9] = 1;
  opusHead[18] = 0;
  const preSkip = opusHead[10]! | (opusHead[11]! << 8);

  const vendor = new TextEncoder().encode("crm");
  const tags = new Uint8Array(16 + vendor.length);
  tags.set(new TextEncoder().encode("OpusTags"));
  tags[8] = vendor.length;
  tags.set(vendor, 12);

  const pages: Uint8Array[] = [];
  const page = (content: Uint8Array[], granule: number, flags: number) => {
    const lacing = content.flatMap((packet) => [
      ...new Array<number>(Math.floor(packet.length / 255)).fill(255),
      packet.length % 255,
    ]);
    const bytes = new Uint8Array(27 + lacing.length + content.reduce((n, p) => n + p.length, 0));
    const view = new DataView(bytes.buffer);
    bytes.set([0x4f, 0x67, 0x67, 0x53, 0, flags]); // "OggS", versión, banderas
    view.setBigInt64(6, BigInt(granule), true);
    view.setUint32(14, 1, true);
    view.setUint32(18, pages.length, true);
    bytes[26] = lacing.length;
    bytes.set(lacing, 27);
    let offset = 27 + lacing.length;
    for (const packet of content) {
      bytes.set(packet, offset);
      offset += packet.length;
    }
    let crc = 0;
    for (const byte of bytes) crc = (crc << 8) ^ CRC[((crc >>> 24) ^ byte) & 0xff]!;
    view.setUint32(22, crc >>> 0, true);
    pages.push(bytes);
  };

  page([opusHead], 0, 0x02);
  page([tags], 0, 0);
  let granule = preSkip;
  let pending: Uint8Array[] = [];
  let segments = 0;
  packets.forEach((packet, i) => {
    const needed = Math.floor(packet.length / 255) + 1;
    if (segments + needed > 255) {
      page(pending, granule, 0);
      pending = [];
      segments = 0;
    }
    pending.push(packet);
    segments += needed;
    granule += opusSamples(packet);
    if (i === packets.length - 1) page(pending, granule, 0x04);
  });

  const out = new Uint8Array(pages.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const bytes of pages) {
    out.set(bytes, offset);
    offset += bytes.length;
  }
  return out;
}
