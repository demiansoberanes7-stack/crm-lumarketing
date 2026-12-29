/**
 * Lectura mínima de un MP4 o MOV: qué es, cuánto dura y dónde está su índice.
 * Instagram exige el índice (`moov`) al principio y los teléfonos lo dejan al final.
 */
export type VideoAtom = { type: string; start: number; size: number; header: number };
export type ReadAt = (position: number, length: number) => Promise<Uint8Array>;

const INDEX_MAX = 32 * 1024 * 1024;
const name = (view: DataView, at: number) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function atomAt(view: DataView, at: number, start: number, end: number): VideoAtom | null {
  if (view.byteLength < at + 8) return null;
  const short = view.getUint32(at);
  const large = short === 1;
  if (large && view.byteLength < at + 16) return null;
  const size = large ? Number(view.getBigUint64(at + 8)) : short === 0 ? end - start : short;
  const header = large ? 16 : 8;
  return size < header || start + size > end ? null : { type: name(view, at + 4), start, size, header };
}

/** Las piezas del archivo; `null` = no es un video completo de este tipo. */
export async function videoAtoms(read: ReadAt, total: number): Promise<VideoAtom[] | null> {
  const atoms: VideoAtom[] = [];
  for (let at = 0; at < total && atoms.length < 200;) {
    const atom = atomAt(viewOf(await read(at, Math.min(16, total - at))), 0, at, total);
    if (!atom) return null;
    atoms.push(atom);
    at += atom.size;
  }
  const has = (type: string) => atoms.some((atom) => atom.type === type);
  return atoms[0]?.type === "ftyp" && has("moov") && has("mdat") && atoms.find((atom) => atom.type === "moov")!.size <= INDEX_MAX ? atoms : null;
}

function children(view: DataView, start: number, end: number): VideoAtom[] {
  const found: VideoAtom[] = [];
  for (let at = start; at + 8 <= end;) {
    const atom = atomAt(view, at, at, end);
    if (!atom) break;
    found.push(atom);
    at += atom.size;
  }
  return found;
}

/** Segundos que dura, según el índice. */
export function videoSeconds(moov: Uint8Array): number | null {
  const view = viewOf(moov);
  const top = atomAt(view, 0, 0, moov.byteLength);
  const header = top && children(view, top.header, top.size).find((atom) => atom.type === "mvhd");
  if (!header) return null;
  const at = header.start + header.header;
  const long = view.getUint8(at) === 1;
  if (header.size < header.header + (long ? 32 : 20)) return null;
  const scale = view.getUint32(at + (long ? 20 : 12));
  const length = long ? Number(view.getBigUint64(at + 24)) : view.getUint32(at + 16);
  return scale > 0 ? length / scale : null;
}

/** Recorre las posiciones que guarda el índice; `null` = no se puede sin rehacerlo. */
export function shiftIndex(moov: Uint8Array, by: number): Uint8Array | null {
  const copy = new Uint8Array(moov);
  const view = viewOf(copy);
  let possible = true;
  const walk = (start: number, end: number) => {
    for (const atom of children(view, start, end)) {
      const inner = atom.start + atom.header;
      if (["trak", "mdia", "minf", "stbl"].includes(atom.type)) walk(inner, atom.start + atom.size);
      if (atom.type !== "stco" && atom.type !== "co64") continue;
      const wide = atom.type === "co64" ? 8 : 4;
      const count = view.getUint32(inner + 4);
      if (inner + 8 + count * wide > atom.start + atom.size) { possible = false; continue; }
      for (let i = 0; i < count; i += 1) {
        const at = inner + 8 + i * wide;
        if (wide === 8) view.setBigUint64(at, view.getBigUint64(at) + BigInt(by));
        else if (view.getUint32(at) + by > 0xffffffff) possible = false;
        else view.setUint32(at, view.getUint32(at) + by);
      }
    }
  };
  const top = atomAt(view, 0, 0, copy.byteLength);
  if (!top) return null;
  walk(top.header, top.size);
  return possible ? copy : null;
}
