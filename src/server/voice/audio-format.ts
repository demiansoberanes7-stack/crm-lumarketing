/**
 * Formato real de un audio, leído de sus primeros bytes. Las redes declaran
 * mal el tipo (una nota de Instagram llega como `video/mp4`) y el proveedor de
 * transcripción decide por la extensión del archivo.
 */
export type AudioFormat = { mimeType: string; extension: string };

export function detectAudioFormat(data: Uint8Array): AudioFormat | null {
  const ascii = (start: number, end: number) =>
    String.fromCharCode(...data.subarray(start, end));
  if (ascii(0, 4) === "OggS") return { mimeType: "audio/ogg", extension: "ogg" };
  if (ascii(4, 8) === "ftyp") return { mimeType: "audio/mp4", extension: "m4a" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return { mimeType: "audio/wav", extension: "wav" };
  if (ascii(0, 4) === "fLaC") return { mimeType: "audio/flac", extension: "flac" };
  if (ascii(0, 5) === "#!AMR") return { mimeType: "audio/amr", extension: "amr" };
  if (ascii(0, 3) === "ID3") return { mimeType: "audio/mpeg", extension: "mp3" };
  if (data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3) {
    return { mimeType: "audio/webm", extension: "webm" };
  }
  if (data[0] === 0xff && ((data[1] ?? 0) & 0xe0) === 0xe0) {
    // Los bits de capa en cero distinguen AAC (ADTS) de MP3.
    return ((data[1] ?? 0) & 0x06) === 0
      ? { mimeType: "audio/aac", extension: "aac" }
      : { mimeType: "audio/mpeg", extension: "mp3" };
  }
  return null;
}
