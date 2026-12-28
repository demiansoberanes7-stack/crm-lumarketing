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
export function improveLight(data: Uint8ClampedArray, strength = 1): void {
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
  // Una foto de noche debe seguir siendo de noche.
  const share = strength * (at(0.5) < 30 && at(0.85) < 90 ? 0.4 : 1);
  const gray = middle ? (mean[0]! + mean[1]! + mean[2]!) / 3 : 0;
  const tables = [0, 1, 2].map((k) => {
    const gain = middle && mean[k]! > 0 ? clamp(1 + (gray / mean[k]! - 1) * 0.45, 0.86, 1.16) : 1;
    return Uint8ClampedArray.from({ length: 256 }, (_, v) => v + (255 * clamp(clamp((v - low) / range, 0, 1) ** gamma * gain, 0, 1) - v) * share);
  });
  for (let i = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) data[i + k] = tables[k]![data[i + k]!]!;
}

/** De -100 a 100, 0 es sin cambio; `auto`, `sharpness` y `noise` van de 0 a 100. */
export type PhotoSettings = Record<"auto" | "exposure" | "contrast" | "highlights" | "shadows" | "whites" | "blacks" | "temperature" | "tint" | "saturation" | "vibrance" | "clarity" | "sharpness" | "noise" | "vignette", number>;
export type SettingKey = keyof PhotoSettings;
export const PLAIN: PhotoSettings = { auto: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, temperature: 0, tint: 0, saturation: 0, vibrance: 0, clarity: 0, sharpness: 0, noise: 0, vignette: 0 };
export const AUTO: PhotoSettings = { ...PLAIN, auto: 100 };
export const SETTING_GROUPS: { title: string; items: { key: SettingKey; label: string; min: 0 | -100 }[] }[] = [
  { title: "Luz", items: [
    { key: "auto", label: "Mejora automática", min: 0 }, { key: "exposure", label: "Exposición", min: -100 }, { key: "contrast", label: "Contraste", min: -100 },
    { key: "highlights", label: "Zonas claras", min: -100 }, { key: "shadows", label: "Sombras", min: -100 }, { key: "whites", label: "Blancos", min: -100 }, { key: "blacks", label: "Negros", min: -100 },
  ] },
  { title: "Color", items: [
    { key: "temperature", label: "Frío o cálido", min: -100 }, { key: "tint", label: "Tinte", min: -100 }, { key: "vibrance", label: "Viveza", min: -100 }, { key: "saturation", label: "Saturación", min: -100 },
  ] },
  { title: "Detalle", items: [
    { key: "clarity", label: "Textura", min: -100 }, { key: "sharpness", label: "Nitidez", min: 0 }, { key: "noise", label: "Quitar grano", min: 0 }, { key: "vignette", label: "Orillas", min: -100 },
  ] },
];
export const PRESETS: { name: string; settings: PhotoSettings }[] = [
  { name: "Original", settings: PLAIN },
  { name: "Automático", settings: AUTO },
  { name: "Luminosa", settings: { ...AUTO, exposure: 18, shadows: 30, highlights: -25, vibrance: 10 } },
  { name: "Cálida", settings: { ...AUTO, temperature: 28, shadows: 12, vibrance: 12 } },
  { name: "Fresca", settings: { ...AUTO, temperature: -20, whites: 10, clarity: 10 } },
  { name: "Exterior", settings: { ...AUTO, highlights: -30, contrast: 12, vibrance: 28, clarity: 15 } },
  { name: "Noche", settings: { ...PLAIN, auto: 40, shadows: 28, highlights: -30, noise: 45, contrast: 8 } },
];

const smooth = (from: number, to: number, value: number) => { const t = clamp((value - from) / (to - from), 0, 1); return t * t * (3 - 2 * t); };

/** Curva de luz: a cada brillo de entrada (0 a 255) le toca uno de salida. */
export function toneCurve(s: PhotoSettings): Float32Array {
  const gain = 2 ** (s.exposure / 60);
  return Float32Array.from({ length: 256 }, (_, v) => {
    // La exposición comprime arriba en lugar de quemar.
    let x = v / 255;
    x = gain > 1 ? 1 - (1 - x) ** gain : x * gain;
    x += (s.blacks / 100) * 0.16 * (1 - smooth(0, 0.35, x)) + (s.whites / 100) * 0.16 * smooth(0.65, 1, x);
    x += (s.shadows / 100) * 0.55 * x * (1 - smooth(0.05, 0.6, x)) + (s.shadows > 0 ? (s.shadows / 100) * 0.04 * (1 - smooth(0, 0.3, x)) * smooth(0, 0.04, x) : 0);
    x += (s.highlights / 100) * 0.3 * (s.highlights > 0 ? (1 - x) * 2 : 0.6) * smooth(0.45, 1, x);
    if (s.contrast) { const c = s.contrast / 100; x += c > 0 ? c * 0.7 * (smooth(0, 1, x) - x) : c * 0.6 * (x - 0.5); }
    return 255 * clamp(x, 0, 1);
  });
}

/** Promedio de alrededor, en dos pasadas: tarda lo mismo con cualquier radio. */
function blur(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  const pass = (from: Float32Array, to: Float32Array, lines: number, length: number, line: number, next: number) => {
    for (let l = 0; l < lines; l++) {
      const start = l * line;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += from[start + clamp(k, 0, length - 1) * next]!;
      for (let i = 0; i < length; i++) {
        to[start + i * next] = sum / (radius * 2 + 1);
        sum += from[start + Math.min(length - 1, i + radius + 1) * next]! - from[start + Math.max(0, i - radius) * next]!;
      }
    }
  };
  const middle = new Float32Array(source.length), result = new Float32Array(source.length);
  pass(source, middle, height, width, width, 1);
  pass(middle, result, width, height, 1, width);
  return result;
}

/** Aplica los ajustes en su lugar. `data` son píxeles RGBA. Igual en la vista previa y en la foto final. */
export function adjustPhoto(data: Uint8ClampedArray, width: number, height: number, s: PhotoSettings): void {
  if (s.auto) improveLight(data, s.auto / 100);
  const curve = toneCurve(s);
  const warm = s.temperature / 100, tint = s.tint / 100;
  const gains = [1 + warm * 0.18 + tint * 0.06, 1 - tint * 0.12, 1 - warm * 0.2 + tint * 0.06];
  const color = warm !== 0 || tint !== 0, tone = curve.some((value, v) => Math.abs(value - v) > 0.01), mood = s.saturation !== 0 || s.vibrance !== 0;
  if (color || tone || mood) {
    const keep = 1 / (0.299 * gains[0]! + 0.587 * gains[1]! + 0.114 * gains[2]!);
    for (let i = 0; i < data.length; i += 4) {
      let r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
      if (color) { r *= gains[0]! * keep; g *= gains[1]! * keep; b *= gains[2]! * keep; }
      let light = 0.299 * r + 0.587 * g + 0.114 * b;
      if (tone) {
        const to = curve[Math.min(255, Math.round(light))]!;
        const ratio = light > 1 ? Math.min(to / light, 6) : 1;
        // Al aclarar, un color muy fuerte se acerca al blanco en lugar de cambiar de tono.
        const top = Math.max(r, g, b) * ratio;
        r *= ratio; g *= ratio; b *= ratio;
        if (top > 255 && top > to) { const pull = (255 - to) / (top - to); r = to + (r - to) * pull; g = to + (g - to) * pull; b = to + (b - to) * pull; }
        if (light <= 1) { r += to - light; g += to - light; b += to - light; }
        light = to;
      }
      if (mood) {
        const top = Math.max(r, g, b), spread = top > 0 ? (top - Math.min(r, g, b)) / top : 0;
        const amount = Math.max(0, 1 + s.saturation / 100 + (s.vibrance / 100) * (1 - spread) * 0.9);
        r = light + (r - light) * amount; g = light + (g - light) * amount; b = light + (b - light) * amount;
      }
      data[i] = r; data[i + 1] = g; data[i + 2] = b;
    }
  }
  if (s.clarity || s.sharpness || s.noise) {
    const light = new Float32Array(width * height);
    for (let i = 0, p = 0; p < light.length; i += 4, p++) light[p] = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
    const side = Math.max(width, height);
    const near = blur(light, width, height, Math.max(1, Math.round(side / 1600)));
    const wide = s.clarity ? blur(light, width, height, Math.max(4, Math.round(side / 60))) : near;
    for (let i = 0, p = 0; p < light.length; i += 4, p++) {
      const now = light[p]!, fine = now - near[p]!;
      // El grano es diferencia chica; un borde es grande y se respeta.
      const grain = s.noise ? -fine * (s.noise / 100) * (1 - smooth(4, 18, Math.abs(fine))) : 0;
      const edge = s.sharpness ? clamp(fine * (s.sharpness / 100) * 1.6, -28, 28) * smooth(1, 5, Math.abs(fine)) : 0;
      const relief = s.clarity ? clamp((now - wide[p]!) * (s.clarity / 100) * 0.55, -40, 40) * (1 - Math.abs(now / 127.5 - 1) ** 2) : 0;
      const change = grain + edge + relief;
      if (change) { data[i] = data[i]! + change; data[i + 1] = data[i + 1]! + change; data[i + 2] = data[i + 2]! + change; }
    }
  }
  if (s.vignette) {
    const cx = width / 2, cy = height / 2, amount = s.vignette / 100;
    for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) {
      const far = smooth(0.45, 1.05, Math.hypot((x - cx) / cx, (y - cy) / cy) / 1.35) * Math.abs(amount) * 0.65;
      if (far) for (let k = 0; k < 3; k++) data[i + k] = amount > 0 ? data[i + k]! + (255 - data[i + k]!) * far * 0.6 : data[i + k]! * (1 - far);
    }
  }
}

export type Point = { x: number; y: number };
/** El trazo es una seña: puntos sobre el objeto o, si se encerró en un círculo, su recuadro. */
export function strokeHints(stroke: Point[]): { points: Point[]; labels: number[] } {
  const lengths = stroke.map((point, i) => (i ? Math.hypot(point.x - stroke[i - 1]!.x, point.y - stroke[i - 1]!.y) : 0));
  const total = lengths.reduce((sum, value) => sum + value, 0);
  const xs = stroke.map((point) => point.x), ys = stroke.map((point) => point.y);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  let twice = 0;
  stroke.forEach((point, i) => { const next = stroke[(i + 1) % stroke.length]!; twice += point.x * next.y - next.x * point.y; });
  const inside = Math.abs(twice) / 2, box = (right - left) * (bottom - top);
  const open = Math.hypot(stroke[0]!.x - stroke.at(-1)!.x, stroke[0]!.y - stroke.at(-1)!.y);
  if (box > 900 && inside > box * 0.5 && open < total * 0.2) return { points: [{ x: left, y: top }, { x: right, y: bottom }], labels: [2, 3] };
  const count = total < 12 ? 1 : Math.min(7, 2 + Math.floor(total / 60));
  const points: Point[] = [];
  let walked = 0, i = 0;
  for (let n = 0; n < count; n++) {
    const goal = count === 1 ? total / 2 : total * (0.06 + (0.88 * n) / (count - 1));
    while (i < stroke.length - 1 && walked + lengths[i + 1]! < goal) walked += lengths[++i]!;
    points.push(stroke[Math.min(i + 1, stroke.length - 1)]!);
  }
  return { points, labels: points.map(() => 1) };
}

/** El recorte que mejor cubre el trazo. Nulo si ninguno le atinó. */
export function bestCut(masks: Float32Array, scores: ArrayLike<number>, width: number, height: number, stroke: Point[]): Uint8Array | null {
  const size = width * height;
  let best = -1, value = 0.55;
  for (let m = 0; m < scores.length; m++) {
    const at = m * size;
    let area = 0, hit = 0;
    for (let i = 0; i < size; i++) if (masks[at + i]! > 0) area++;
    for (const point of stroke) if (masks[at + clamp(Math.round(point.y), 0, height - 1) * width + clamp(Math.round(point.x), 0, width - 1)]! > 0) hit++;
    const covered = hit / stroke.length;
    if (covered < 0.5 || area < 40 || area > size * 0.85) continue;
    const score = scores[m]! * 0.6 + covered * 0.4;
    if (score > value) { value = score; best = m; }
  }
  return best < 0 ? null : Uint8Array.from({ length: size }, (_, i) => (masks[best * size + i]! > 0 ? 1 : 0));
}

/** Suma al recorte su sombra: el suelo más oscuro pegado a la parte baja. `light` es el brillo de cada píxel. */
export function withShadow(cut: Uint8Array, light: Uint8Array, width: number, height: number): Uint8Array {
  let left = width, right = -1, top = height, bottom = -1, area = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (cut[y * width + x]) { area++; if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y; }
  if (right < 0) return cut;
  const tall = bottom - top + 1, wide = right - left + 1;
  const x0 = Math.max(0, Math.round(left - wide * 0.12)), x1 = Math.min(width - 1, Math.round(right + wide * 0.12));
  const floorEnd = Math.min(height - 1, Math.round(bottom + Math.max(12, tall * 0.3)));
  const histogram = new Uint32Array(256);
  let counted = 0;
  for (let y = bottom; y <= floorEnd; y++) for (let x = x0; x <= x1; x++) if (!cut[y * width + x]) { histogram[light[y * width + x]!]!++; counted++; }
  if (counted < 60) return cut;
  let sum = 0, floor = 0;
  while (floor < 255 && (sum += histogram[floor]!) < counted * 0.7) floor++;
  if (floor < 40) return cut;
  const y0 = Math.round(top + tall * 0.6), y1 = Math.min(height - 1, Math.round(bottom + tall * 0.25)), limit = floor * 0.72;
  const dark = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && light[y * width + x]! < limit;
  const result = Uint8Array.from(cut);
  const queue: number[] = [];
  let zone = 0, darkZone = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (cut[y * width + x]) queue.push(y * width + x); else { zone++; if (dark(x, y)) darkZone++; }
  // Si casi todo está oscuro no es una sombra: es agua, un piso negro o la noche.
  if (darkZone > zone * 0.5) return cut;
  let added = 0;
  while (queue.length) {
    const p = queue.pop()!, px = p % width, py = (p - px) / width;
    for (const [x, y] of [[px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]] as const) {
      const q = y * width + x;
      // Una raya delgada —una junta del piso— no es sombra.
      if (dark(x, y) && !result[q] && dark(x + 1, y + 1) && dark(x - 1, y - 1)) { result[q] = 1; added++; queue.push(q); }
    }
  }
  return added > area * 0.35 ? cut : result;
}

/** Ensancha lo marcado para que no quede la orilla del objeto. */
export function grow(cut: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const soft = blur(Float32Array.from(cut), width, height, radius);
  return Uint8Array.from(soft, (value, i) => (cut[i] || value > 0.12 ? 1 : 0));
}

/** Cuánto grano le falta al relleno para parecerse a la foto. Recibe diferencias entre píxeles vecinos. */
export function missingGrain(around: number[], filled: number[]): number {
  const level = (list: number[]) => (list.length < 50 ? 0 : [...list].sort((a, b) => a - b)[Math.floor(list.length * 0.4)]! / 0.74);
  return Math.min(6, Math.sqrt(Math.max(0, level(around) ** 2 - level(filled) ** 2)));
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
