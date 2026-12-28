export const MAX_PHOTOS = 20;
export const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** Suficiente para cualquier portal y cabe en la memoria de un teléfono. */
export const MAX_SIDE = 3200;

/** Medidas de trabajo, sin agrandar. */
export function fitSide(width: number, height: number, side = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Luz y color de una foto, en su lugar. `data` son píxeles RGBA. Estira la luz,
 * aclara lo oscuro y corrige a medias el tono amarillo o azul: el cuarto debe
 * seguir pareciéndose al cuarto.
 */
export function improveLight(data: Uint8ClampedArray): void {
  const histogram = new Uint32Array(256);
  const mean = [0, 0, 0];
  let counted = 0, middle = 0;
  const step = Math.max(1, Math.floor(data.length / 4 / 400_000)) * 4;
  for (let i = 0; i < data.length; i += step) {
    const light = Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!);
    histogram[light]!++;
    counted++;
    // Ni negros ni quemados dicen de qué color es la luz.
    if (light > 40 && light < 235) { for (let k = 0; k < 3; k++) mean[k]! += data[i + k]!; middle++; }
  }
  if (!counted) return;
  const at = (share: number) => { let sum = 0; for (let v = 0; v < 256; v++) { sum += histogram[v]!; if (sum >= counted * share) return v; } return 255; };
  const low = Math.min(at(0.004), 48);
  const high = Math.max(at(0.992), 170);
  const range = Math.max(high - low, 60);
  const typical = clamp((at(0.5) - low) / range, 0.05, 0.95);
  const gamma = clamp(Math.log(0.52) / Math.log(typical), 0.62, 1.12);
  const gray = middle ? (mean[0]! + mean[1]! + mean[2]!) / 3 : 0;
  const tables = [0, 1, 2].map((k) => {
    const gain = middle && mean[k]! > 0 ? clamp(1 + (gray / mean[k]! - 1) * 0.45, 0.86, 1.16) : 1;
    return Uint8ClampedArray.from({ length: 256 }, (_, v) => 255 * clamp(clamp((v - low) / range, 0, 1) ** gamma * gain, 0, 1));
  });
  for (let i = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) data[i + k] = tables[k]![data[i + k]!]!;
}

export type Box = { x: number; y: number; width: number; height: number };
/** El trozo de foto que ve la IA: lo marcado y bastante alrededor para saber con qué rellenar. */
export function workArea(mark: Box, width: number, height: number): Box {
  const side = Math.max(256, mark.width * 2.2, mark.height * 2.2);
  const w = Math.min(width, Math.ceil(Math.max(side, mark.width + 64)));
  const h = Math.min(height, Math.ceil(Math.max(side, mark.height + 64)));
  return { x: Math.round(clamp(mark.x + mark.width / 2 - w / 2, 0, width - w)), y: Math.round(clamp(mark.y + mark.height / 2 - h / 2, 0, height - h)), width: w, height: h };
}

/** Sin acentos: algunos equipos pierden el nombre completo al descargarlo con ellos. */
const clean = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_ -]+/g, " ").trim().replace(/\s+/g, "_").slice(0, 60);
/** «Sala 1.HEIC.jpg» → «Sala_1_limpia.jpg», sin repetir nombres dentro del ZIP. */
export function cleanNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const base = clean(name.replace(/\.[^.]+$/, "")) || "foto";
    let result = `${base}_limpia.jpg`;
    for (let n = 2; used.has(result.toLowerCase()); n++) result = `${base}_${n}_limpia.jpg`;
    used.add(result.toLowerCase());
    return result;
  });
}
export const zipName = (title: string) => `${clean(title) || "Propiedad"}_Fotografias_Limpias.zip`;
