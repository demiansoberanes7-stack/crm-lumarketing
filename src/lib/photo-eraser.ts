import { fitSide, workArea, type Box } from "@/lib/photo-edit";

/**
 * Quita lo marcado de una foto con un modelo que corre en este mismo aparato
 * (MI-GAN, ver public/modelos/LICENCIAS.txt). La foto no se manda a ningún lado.
 */
type Tensor = { data: Uint8Array; dispose?: () => void };
type Session = { run: (feeds: Record<string, unknown>) => Promise<Record<string, Tensor>> };
type Runtime = {
  env: { wasm: { numThreads: number; wasmPaths: string; proxy: boolean } };
  InferenceSession: { create: (model: string, options: object) => Promise<Session> };
  Tensor: new (type: "uint8", data: Uint8Array, dims: number[]) => unknown;
};
const BASE = "/modelos/ort-1.31.1/";
const MODEL = "/modelos/migan-v2.onnx";
const MODEL_SIDE = 1024;
let loading: Promise<{ runtime: Runtime; session: Session }> | null = null;

export function loadEraser(): Promise<{ runtime: Runtime; session: Session }> {
  loading ??= (async () => {
    const runtime = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${window.location.origin}${BASE}ort.wasm.min.mjs`)) as Runtime;
    runtime.env.wasm.numThreads = 1;
    runtime.env.wasm.wasmPaths = BASE;
    // En otro hilo: la pantalla no se congela mientras trabaja.
    runtime.env.wasm.proxy = true;
    return { runtime, session: await runtime.InferenceSession.create(MODEL, { executionProviders: ["wasm"] }) };
  })().catch((error) => { loading = null; throw error; });
  return loading;
}

export function newCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Este navegador no puede editar fotos.");
  return [canvas, context];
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

/** Rellena lo marcado sobre `photo`. `mask` puede ser más chica: solo importa dónde está pintada. */
export async function erase(photo: HTMLCanvasElement, mask: HTMLCanvasElement): Promise<boolean> {
  const found = markedBox(mask);
  if (!found) return false;
  const sx = photo.width / mask.width, sy = photo.height / mask.height;
  const area = workArea({ x: found.x * sx, y: found.y * sy, width: found.width * sx, height: found.height * sy }, photo.width, photo.height);
  const { width, height } = fitSide(area.width, area.height, MODEL_SIDE);
  const { runtime, session } = await loadEraser();

  const [piece, pieceContext] = newCanvas(width, height);
  pieceContext.drawImage(photo, area.x, area.y, area.width, area.height, 0, 0, width, height);
  const [mark, markContext] = newCanvas(width, height);
  const draw = (grow: number) => markContext.drawImage(mask, area.x / sx, area.y / sy, area.width / sx, area.height / sy, -grow, -grow, width + grow * 2, height + grow * 2);
  // Un poco más ancho que el trazo: el borde y la sombra del objeto también se van.
  for (const [dx, dy] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, -3], [3, -3], [-3, 3]]) { markContext.save(); markContext.translate(dx!, dy!); draw(0); markContext.restore(); }

  const size = width * height;
  const source = pieceContext.getImageData(0, 0, width, height);
  const marked = markContext.getImageData(0, 0, width, height).data;
  const image = new Uint8Array(size * 3), hole = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    for (let k = 0; k < 3; k++) image[k * size + i] = source.data[i * 4 + k]!;
    hole[i] = marked[i * 4 + 3]! > 20 ? 0 : 255;
  }
  const output = await session.run({ image: new runtime.Tensor("uint8", image, [1, 3, height, width]), mask: new runtime.Tensor("uint8", hole, [1, 1, height, width]) });
  const result = output.result!.data;
  for (let i = 0; i < size; i++) for (let k = 0; k < 3; k++) source.data[i * 4 + k] = result[k * size + i]!;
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
