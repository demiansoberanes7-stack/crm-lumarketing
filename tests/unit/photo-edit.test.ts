import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adjustPhoto, AUTO, bestCut, cleanNames, fitSide, grow, improveLight, missingGrain, PLAIN, PRESETS, SETTING_GROUPS, strokeHints, toneCurve, withShadow, workArea, zipName, type SettingKey } from "@/lib/photo-edit";

const pixels = (...colors: number[][]) => Uint8ClampedArray.from(Array.from({ length: 400 }, (_, i) => [...colors[i % colors.length]!, 255]).flat());
const light = (data: Uint8ClampedArray) => { let sum = 0; for (let i = 0; i < data.length; i += 4) sum += (data[i]! + data[i + 1]! + data[i + 2]!) / 3; return sum / (data.length / 4); };

describe("limpiar fotos en el aparato", () => {
  it("nombres claros, sin repetir y sin salirse de la carpeta", () => {
    expect(cleanNames(["sala.jpg", "Sala.png", "IMG 0012.jpeg", "../../x.jpg", ".jpg"])).toEqual(["sala_limpia.jpg", "Sala_2_limpia.jpg", "IMG_0012_limpia.jpg", "x_limpia.jpg", "foto_limpia.jpg"]);
    expect(zipName("")).toBe("Propiedad_Fotografias_Limpias.zip");
  });
  it("aclara una foto oscura y casi no toca una buena", () => {
    const dark = pixels([20, 20, 20], [50, 50, 50], [80, 80, 80], [110, 110, 110]);
    const before = light(dark);
    improveLight(dark);
    expect(light(dark)).toBeGreaterThan(before + 25);
    const good = pixels([5, 5, 5], [90, 90, 90], [135, 135, 135], [180, 180, 180], [250, 250, 250]);
    const was = light(good);
    improveLight(good);
    expect(Math.abs(light(good) - was)).toBeLessThan(15);
  });
  it("corrige el tono amarillo sin volver gris la foto", () => {
    const yellow = pixels([10, 9, 6], [150, 135, 95], [200, 180, 130], [240, 220, 170]);
    improveLight(yellow);
    const [r, , b] = [yellow[4]!, yellow[5]!, yellow[6]!];
    expect(r - b).toBeLessThan(55);
    expect(r).toBeGreaterThan(b);
    expect(yellow[3]).toBe(255);
  });
  it("trabaja solo alrededor de lo marcado y nunca fuera de la foto", () => {
    expect(workArea({ x: 0, y: 0, width: 40, height: 40 }, 3200, 2400)).toEqual({ x: 0, y: 0, width: 256, height: 256 });
    const edge = workArea({ x: 3000, y: 2300, width: 200, height: 100 }, 3200, 2400);
    expect(edge.x + edge.width).toBe(3200);
    expect(edge.y + edge.height).toBe(2400);
    expect(workArea({ x: 0, y: 0, width: 3000, height: 2000 }, 3200, 2400)).toEqual({ x: 0, y: 0, width: 3200, height: 2400 });
    expect(fitSide(8000, 6000)).toEqual({ width: 3200, height: 2400 });
  });
  it.each([
    ["migan-v2", "6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b"],
    ["efficientsam-ti-codificar", "7a73ee65aa2c37237c89b4b18e73082f757ffb173899609c5d97a2bbd4ebb02d"],
    ["efficientsam-ti-recortar", "e1afe46232c3bfa3470a6a81c7d3181836a94ea89528aff4e0f2d2c611989efd"],
  ])("el modelo %s es la copia original", (name, hash) => {
    expect(createHash("sha256").update(readFileSync(`public/modelos/${name}.onnx`)).digest("hex")).toBe(hash);
  });
  it("una foto de noche no se vuelve de día", () => {
    const night = pixels([4, 6, 10], [10, 14, 18], [18, 22, 24], [60, 66, 50]);
    improveLight(night);
    expect(light(night)).toBeLessThan(70);
  });
});

describe("ajustes de luz y color", () => {
  const scene = () => pixels([30, 28, 26], [90, 80, 70], [150, 140, 120], [220, 215, 210]);
  const after = (change: Partial<Record<SettingKey, number>>) => { const data = scene(); adjustPhoto(data, 20, 20, { ...PLAIN, ...change }); return data; };
  it("en cero no toca un solo píxel", () => expect(after({})).toEqual(scene()));
  it("cada control hace lo que dice", () => {
    const base = scene();
    expect(light(after({ exposure: 40 }))).toBeGreaterThan(light(base) + 15);
    expect(light(after({ exposure: -40 }))).toBeLessThan(light(base) - 15);
    const shadows = after({ shadows: 80 });
    expect(shadows[0]! - base[0]!).toBeGreaterThan(8);
    expect(Math.abs(shadows[12]! - base[12]!)).toBeLessThan(3);
    const highlights = after({ highlights: -80 });
    expect(base[12]! - highlights[12]!).toBeGreaterThan(15);
    expect(Math.abs(highlights[0]! - base[0]!)).toBeLessThan(3);
    const warm = after({ temperature: 60 });
    expect(warm[8]! - warm[10]!).toBeGreaterThan(base[8]! - base[10]! + 10);
    const gray = after({ saturation: -100 });
    expect(Math.abs(gray[8]! - gray[10]!)).toBeLessThanOrEqual(1);
    const contrast = after({ contrast: 80 });
    expect(contrast[12]! - contrast[0]!).toBeGreaterThan(base[12]! - base[0]!);
  });
  it("la curva nunca se invierte, ni con todo al extremo", () => {
    for (const key of ["exposure", "contrast", "highlights", "shadows", "whites", "blacks"] as const) for (const value of [-100, 100]) {
      const curve = toneCurve({ ...PLAIN, [key]: value });
      for (let v = 1; v < 256; v++) expect(curve[v]!, `${key} ${value} en ${v}`).toBeGreaterThanOrEqual(curve[v - 1]! - 0.6);
    }
  });
  it("todos los estilos y controles usan ajustes que existen", () => {
    expect(new Set(SETTING_GROUPS.flatMap((group) => group.items.map((item) => item.key)))).toEqual(new Set(Object.keys(PLAIN)));
    for (const preset of PRESETS) expect(Object.keys(preset.settings).sort()).toEqual(Object.keys(AUTO).sort());
  });
});

describe("recorte con el trazo de seña", () => {
  const W = 100, H = 100;
  const box = (x0: number, y0: number, x1: number, y1: number) => Uint8Array.from({ length: W * H }, (_, i) => { const x = i % W, y = Math.floor(i / W); return x >= x0 && x <= x1 && y >= y0 && y <= y1 ? 1 : 0; });
  const count = (cut: Uint8Array) => cut.reduce((sum, value) => sum + value, 0);
  it("una raya da puntos y un círculo da un recuadro", () => {
    expect(strokeHints([{ x: 5, y: 5 }])).toEqual({ points: [{ x: 5, y: 5 }], labels: [1] });
    const line = strokeHints(Array.from({ length: 50 }, (_, i) => ({ x: i * 4, y: 10 })));
    expect(line.labels.every((label) => label === 1)).toBe(true);
    expect(line.points.length).toBeGreaterThan(2);
    const circle = strokeHints(Array.from({ length: 60 }, (_, i) => ({ x: 100 + 50 * Math.cos((i / 60) * 6.2), y: 100 + 50 * Math.sin((i / 60) * 6.2) })));
    expect(circle.labels).toEqual([2, 3]);
  });
  it("elige el recorte que cubre el trazo y descarta la foto entera", () => {
    const masks = Float32Array.from([...box(0, 0, 99, 99), ...box(30, 30, 60, 60), ...box(80, 80, 99, 99)].map((value) => value - 0.5));
    const cut = bestCut(masks, [0.99, 0.8, 0.95], W, H, [{ x: 40, y: 40 }, { x: 50, y: 50 }]);
    expect(count(cut!)).toBe(31 * 31);
    expect(bestCut(masks, [0.99, 0.8, 0.95], W, H, [{ x: 5, y: 5 }])).toBeNull();
  });
  it("suma la sombra del suelo, pero no un fondo oscuro", () => {
    const cut = box(30, 20, 69, 69);
    const shade = box(30, 66, 74, 75);
    const floor = Uint8Array.from(shade, (value) => (value ? 60 : 180));
    const more = withShadow(cut, floor, W, H);
    expect(more[73 * W + 50]).toBe(1);
    expect(more[90 * W + 50]).toBe(0);
    expect(withShadow(cut, new Uint8Array(W * H).fill(20), W, H)).toEqual(cut);
  });
  it("ensancha la orilla y calcula el grano que falta", () => {
    expect(count(grow(box(40, 40, 60, 60), W, H, 4))).toBeGreaterThan(21 * 21 + 100);
    expect(missingGrain(Array(100).fill(6), Array(100).fill(0))).toBeGreaterThan(3);
    expect(missingGrain(Array(100).fill(0), Array(100).fill(6))).toBe(0);
  });
});
