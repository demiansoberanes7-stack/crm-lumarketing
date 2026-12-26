import { z } from "zod";

export const MAX_PHOTOS = 20;
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const PHOTO_FIXES = {
  objetos: { label: "Quitar basura y objetos sueltos", prompt: "Remove trash, clutter, cables, personal items and loose objects that are not part of the property." },
  luz: { label: "Mejorar luz y color", prompt: "Correct exposure and white balance so the light looks natural and even." },
  personas: { label: "Quitar personas y reflejos de la cámara", prompt: "Remove people, pets and the reflection of the photographer." },
} as const;
export type PhotoFix = keyof typeof PHOTO_FIXES;
export const photoFixesSchema = z.array(z.enum(Object.keys(PHOTO_FIXES) as [PhotoFix, ...PhotoFix[]])).min(1).max(3);

/** Limpiar no es maquillar: quien compra debe ver la propiedad que existe. */
export const photoPrompt = (fixes: PhotoFix[]) => [
  "Edit this real estate photo.",
  ...[...new Set(fixes)].map((fix) => PHOTO_FIXES[fix].prompt),
  "Keep the exact same camera angle, framing, walls, floors, windows, doors, built-in fixtures, furniture and proportions.",
  "Never hide or repair damage such as cracks, stains, damp or broken parts. Do not add furniture, decoration, plants, text or watermarks. Do not change the view outside the windows.",
  "The result must look like the same photograph, not a render.",
].join(" ");

/** Las proporciones que aceptan los modelos de imagen. */
const RATIOS: [string, number][] = [["1:1", 1], ["4:3", 4 / 3], ["3:4", 3 / 4], ["3:2", 1.5], ["2:3", 2 / 3], ["16:9", 16 / 9], ["9:16", 9 / 16]];
export const nearestRatio = (width: number, height: number): string =>
  RATIOS.reduce((best, item) => (Math.abs(Math.log(item[1] / (width / height))) < Math.abs(Math.log(best[1] / (width / height))) ? item : best))[0];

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

export type PhotoAnswer = { image: string } | { error: string; retry: boolean };
/** Mientras la IA trabaja llegan renglones vacíos para que la conexión no se corte; el último trae la respuesta. */
export function readAnswer(text: string): PhotoAnswer {
  try {
    const parsed = JSON.parse(text.trim()) as Partial<{ image: string; error: string; retry: boolean }>;
    if (typeof parsed.image === "string") return { image: parsed.image };
    if (typeof parsed.error === "string") return { error: parsed.error, retry: parsed.retry === true };
  } catch { /* se cortó a la mitad */ }
  return { error: "Se cortó la conexión antes de terminar esta foto.", retry: true };
}
