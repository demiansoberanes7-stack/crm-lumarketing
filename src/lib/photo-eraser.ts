import { bestCut, fitSide, grow, missingGrain, strokeHints, withShadow, workArea, type Box, type Point } from "@/lib/photo-edit";

/**
 * Recorta y quita objetos con modelos que corren en este mismo aparato
 * (EfficientSAM y MI-GAN, ver public/modelos/LICENCIAS.txt). La foto no se manda a ningún lado.
 */
type Tensor = { data: Uint8Array | Float32Array; dims: readonly number[]; dispose?: () => void };
type Session = { run: (feeds: Record<string, unknown>) => Promise<Record<string, Tensor>> };
type Runtime = {
  env: { wasm: { numThreads: number; wasmPaths: string; proxy: boolean } };
  InferenceSession: { create: (model: string, options: object) => Promise<Session> };
  Tensor: new (type: "uint8" | "float32" | "int64", data: Uint8Array | Float32Array | BigInt64Array, dims: number[]) => unknown;
};
const BASE = "/modelos/ort-1.31.1/";
const MODEL_SIDE = 1024;

/** Lo pide una vez; si falla, el siguiente intento vuelve a pedirlo. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => (pending ??= load().catch((error) => { pending = null; throw error; }));
}
const loadRuntime = once(async () => {
  const runtime = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${window.location.origin}${BASE}ort.wasm.min.mjs`)) as Runtime;
  runtime.env.wasm.numThreads = 1;
  runtime.env.wasm.wasmPaths = BASE;
  // En otro hilo: la pantalla no se congela mientras trabaja.
  runtime.env.wasm.proxy = true;
  return runtime;
});
const model = (file: string) => once(async () => (await loadRuntime()).InferenceSession.create(`/modelos/${file}`, { executionProviders: ["wasm"], enableCpuMemArena: false }));
const loadFill = model("migan-v2.onnx");
const loadReader = model("efficientsam-ti-codificar.onnx");
const loadCutter = model("efficientsam-ti-recortar.onnx");
/** Se adelanta la descarga mientras la persona ve la foto. */
export const loadEraser = () => Promise.all([loadCutter(), loadFill()]);

export function newCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Este navegador no puede editar fotos.");
  return [canvas, context];
}

/** La foto ya leída por la IA: con esto, cada recorte sale al momento. */
export type Reading = { width: number; height: number; light: Uint8Array; embedding: Tensor };

export async function readPhoto(photo: HTMLCanvasElement): Promise<Reading> {
  const { width, height } = fitSide(photo.width, photo.height, MODEL_SIDE);
  const [small, context] = newCanvas(width, height);
  context.drawImage(photo, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  small.width = small.height = 0;
  const size = width * height, image = new Float32Array(size * 3), light = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    for (let k = 0; k < 3; k++) image[k * size + i] = data[i * 4 + k]! / 255;
    light[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
  }
  const [runtime, session] = await Promise.all([loadRuntime(), loadReader()]);
  const output = await session.run({ batched_images: new runtime.Tensor("float32", image, [1, 3, height, width]) });
  return { width, height, light, embedding: output.image_embeddings! };
}

/** El objeto que señala el trazo, completo y con su sombra. `stroke` viene de 0 a 1. Nulo si no lo encontró. */
export async function cutObject({ width, height, light, embedding }: Reading, stroke: Point[], shadow: boolean): Promise<HTMLCanvasElement | null> {
  const path = stroke.map((point) => ({ x: point.x * width, y: point.y * height }));
  const { points, labels } = strokeHints(path);
  const [runtime, session] = await Promise.all([loadRuntime(), loadCutter()]);
  const output = await session.run({
    // Una copia: el hilo de la IA se queda con lo que recibe.
    image_embeddings: new runtime.Tensor("float32", Float32Array.from(embedding.data), [...embedding.dims]),
    batched_point_coords: new runtime.Tensor("float32", Float32Array.from(points.flatMap((point) => [point.x, point.y])), [1, 1, points.length, 2]),
    batched_point_labels: new runtime.Tensor("float32", Float32Array.from(labels), [1, 1, labels.length]),
    orig_im_size: new runtime.Tensor("int64", BigInt64Array.from([BigInt(height), BigInt(width)]), [2]),
  });
  const box = labels[0] === 2;
  const middle = { x: (points[0]!.x + points.at(-1)!.x) / 2, y: (points[0]!.y + points.at(-1)!.y) / 2 };
  const found = bestCut(output.output_masks!.data as Float32Array, output.iou_predictions!.data, width, height, box ? [middle] : points);
  if (!found) return null;
  const cut = grow(shadow ? withShadow(found, light, width, height) : found, width, height, Math.max(3, Math.round(Math.max(width, height) / 130)));
  const [canvas, context] = newCanvas(width, height);
  const pixels = context.createImageData(width, height);
  for (let i = 0; i < cut.length; i++) if (cut[i]) { pixels.data[i * 4] = 225; pixels.data[i * 4 + 1] = 29; pixels.data[i * 4 + 2] = 72; pixels.data[i * 4 + 3] = 255; }
  context.putImageData(pixels, 0, 0);
  return canvas;
}

/** Dónde hay marca. Nulo si no se marcó nada. */
function markedBox(mask: HTMLCanvasElement): Box | null {
  const { width, height } = mask;
  const { data } = mask.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, width, height);
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]! > 20) {
    if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y;
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** El mismo hueco se puede rellenar de varias formas: normal, viendo la foto en espejo y con más orilla. */
export const VERSIONS = 3;

/** Rellena lo marcado sobre `photo`. `mask` puede ser más chica: solo importa dónde está pintada. */
export async function erase(photo: HTMLCanvasElement, mask: HTMLCanvasElement, version = 0): Promise<boolean> {
  const mirror = version === 1, edge = version === 2 ? 3 : 1;
  const found = markedBox(mask);
  if (!found) return false;
  const sx = photo.width / mask.width, sy = photo.height / mask.height;
  const area = workArea({ x: found.x * sx, y: found.y * sy, width: found.width * sx, height: found.height * sy }, photo.width, photo.height);
  const { width, height } = fitSide(area.width, area.height, MODEL_SIDE);
  const [runtime, session] = await Promise.all([loadRuntime(), loadFill()]);

  const [piece, pieceContext] = newCanvas(width, height);
  pieceContext.drawImage(photo, area.x, area.y, area.width, area.height, 0, 0, width, height);
  const [mark, markContext] = newCanvas(width, height);
  const draw = () => markContext.drawImage(mask, area.x / sx, area.y / sy, area.width / sx, area.height / sy, 0, 0, width, height);
  // Un poco más ancho que el trazo: el borde y la sombra del objeto también se van.
  for (const [dx, dy] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, -3], [3, -3], [-3, 3]]) { markContext.save(); markContext.translate(dx! * edge, dy! * edge); draw(); markContext.restore(); }

  const size = width * height;
  const source = pieceContext.getImageData(0, 0, width, height);
  const marked = markContext.getImageData(0, 0, width, height).data;
  const image = new Uint8Array(size * 3), hole = new Uint8Array(size);
  // En espejo, cada renglón se lee de derecha a izquierda.
  const place = (i: number) => (mirror ? i - (i % width) + width - 1 - (i % width) : i);
  for (let i = 0; i < size; i++) {
    const to = place(i);
    for (let k = 0; k < 3; k++) image[k * size + to] = source.data[i * 4 + k]!;
    hole[to] = marked[i * 4 + 3]! > 20 ? 0 : 255;
  }
  const output = await session.run({ image: new runtime.Tensor("uint8", image, [1, 3, height, width]), mask: new runtime.Tensor("uint8", hole, [1, 1, height, width]) });
  const result = output.result!.data;
  const around: number[] = [], filled: number[] = [];
  for (let i = 0; i < size - 1; i++) {
    const inside = marked[i * 4 + 3]! > 20;
    if ((inside ? i % 3 : i % 7) === 0) (inside ? filled : around).push(Math.abs(inside ? result[size + place(i)]! - result[size + place(i + 1)]! : source.data[i * 4 + 1]! - source.data[i * 4 + 5]!));
  }
  // El relleno sale liso; el mismo grano de la cámara lo disimula.
  const grain = missingGrain(around, filled);
  for (let i = 0; i < size; i++) {
    const noise = grain && marked[i * 4 + 3]! > 20 ? (Math.random() + Math.random() + Math.random() - 1.5) * 2 * grain : 0;
    for (let k = 0; k < 3; k++) source.data[i * 4 + k] = result[k * size + place(i)]! + noise;
  }
  pieceContext.putImageData(source, 0, 0);
  output.result!.dispose?.();

  // Solo se pega lo marcado y una orilla suave: el resto conserva los píxeles de la cámara.
  const [soft, softContext] = newCanvas(Math.max(1, Math.round(width / 10)), Math.max(1, Math.round(height / 10)));
  softContext.drawImage(mark, 0, 0, soft.width, soft.height);
  const [patch, patchContext] = newCanvas(width, height);
  patchContext.drawImage(soft, 0, 0, width, height);
  patchContext.drawImage(mark, 0, 0);
  patchContext.globalCompositeOperation = "source-in";
  patchContext.drawImage(piece, 0, 0);
  photo.getContext("2d")!.drawImage(patch, area.x, area.y, area.width, area.height);
  return true;
}
