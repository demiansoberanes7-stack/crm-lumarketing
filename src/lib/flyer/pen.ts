import QRCode from "qrcode";
import { safeFichaText } from "@/lib/catalog/ficha-text";
import { textWidth } from "./helvetica";
import type { FlyerLayoutId } from "./model";

/**
 * Dibujo del volante como lista de trazos, en píxeles CSS (96 por pulgada) y
 * con el eje Y hacia abajo. La vista previa los pinta como SVG y el servidor
 * como PDF: al salir los dos de aquí, lo que se ve es lo que se imprime.
 */
export const FLYER_W = 408; // 4.25 in
export const FLYER_H = 528; // 5.5 in
/** Hoja carta con cuatro volantes. */
export const SHEET_W = FLYER_W * 2;
export const SHEET_H = FLYER_H * 2;

export const X = 25;
export const W = FLYER_W - X * 2;
export const BOTTOM = FLYER_H - 14.4;
export const GAP = 6;
export const INK = "#141824";

export type FlyerOp =
  | { kind: "rect"; x: number; y: number; w: number; h: number; r?: number; fill?: string; stroke?: string; strokeWidth?: number }
  | { kind: "text"; x: number; y: number; text: string; size: number; bold: boolean; fill: string; spacing: number; width: number }
  | { kind: "icon"; x: number; y: number; size: number; d: string; stroke: string; strokeWidth: number }
  | { kind: "photo"; x: number; y: number; w: number; h: number; r: number; photoId: string; background: string }
  | { kind: "logo"; x: number; y: number; w: number; h: number; logoId: string }
  | { kind: "qr"; x: number; y: number; size: number; modules: number; d: string };

export type FlyerLayout = { ops: FlyerOp[]; clipped: Array<"title" | "feat" | "info"> };

export const ICONS = {
  ter: "M3 17 17 3l4 4L7 21H3zM14 6l4 4",
  con: "M4 21V8l8-5 8 5v13M9 21v-6h6v6",
  rec: "M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 15h18M7 9V6h10v3",
  ban: "M3 12h18v3a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 12V6a2 2 0 0 1 4 0M6 19l-1 2M18 19l1 2",
  aut: "M5 16V11l2-5h10l2 5v5M3 16h18v3H3zM7 13h.01M17 13h.01",
  niv: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5",
  pin: "M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12zM14.5 10a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0",
  chk: "M5 12l5 5 9-10",
  tel: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
};

const TEXT_KEYS = ["brand", "tag", "status", "title", "loc", "pl", "price", "cur", "fin", "feat", "info", "lbl", "adv", "tel", "email", "qrt"] as const;

/** Contenido ya resuelto de un volante, sea de una propiedad o de diseño libre. */
export type FlyerArt = Record<(typeof TEXT_KEYS)[number], string> & {
  c1: string;
  c2: string;
  background: string;
  ink: string;
  specs: Array<{ label: string; value: string; icon?: keyof typeof ICONS }>;
  photoIds: string[];
  /** Sin fotos: reservar su lugar o aprovecharlo para el texto. */
  keepGallery: boolean;
  layout: FlyerLayoutId;
  qr: string;
  /** Logo ya resuelto. Sin él se escribe la marca con letras. */
  logo: FlyerLogo | null;
};

/** `light`: marca clara hecha para fondo oscuro; sobre blanco no se vería. */
export type FlyerLogo = { id: string; ratio: number; light?: boolean };

/** Tamaño del logo que cabe en la caja sin deformarse. */
export function logoSize(logo: FlyerLogo, maxW: number, maxH: number) {
  const h = Math.min(maxH, maxW / logo.ratio);
  return { w: h * logo.ratio, h };
}

export type FlyerText = Record<(typeof TEXT_KEYS)[number], string>;

/** Textos sin caracteres que las fuentes del PDF no tienen. */
export function cleanText(art: FlyerArt): FlyerText {
  return Object.fromEntries(TEXT_KEYS.map((key) => [key, safeFichaText(art[key])])) as FlyerText;
}

export type TextOptions = { bold?: boolean; fill?: string; spacing?: number; align?: "left" | "center" | "right" };

/** Junta los trazos de un volante. `text` devuelve el ancho dibujado. */
export function createPen(ink: string) {
  const ops: FlyerOp[] = [];
  const text = (value: string, x: number, y: number, size: number, options: TextOptions = {}) => {
    if (!value) return 0;
    const { bold = false, fill = ink, spacing = 0, align = "left" } = options;
    // El espaciado de la última letra no se ve: se descuenta al alinear.
    const width = textWidth(value, size, bold, spacing) - spacing;
    ops.push({ kind: "text", x: align === "left" ? x : align === "center" ? x - width / 2 : x - width, y, text: value, size, bold, fill, spacing, width });
    return width;
  };
  return { ops, text };
}

function channels(color: string): [number, number, number] {
  return [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as [number, number, number];
}

/** Mezcla con el fondo: `amount` 0 = el fondo, 1 = el color. */
export function mix(color: string, background: string, amount: number): string {
  const base = channels(background);
  return `#${channels(color).map((c, i) => Math.round(base[i]! + (c - base[i]!) * amount).toString(16).padStart(2, "0")).join("")}`;
}

/** Texto blanco u oscuro según el fondo, para que un color claro siga leyéndose. */
export function textOn(background: string): string {
  const [r, g, b] = channels(background).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? INK : "#ffffff";
}

export function wrap(text: string, size: number, bold: boolean, max: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ").filter(Boolean)) {
    const joined = current ? `${current} ${word}` : word;
    if (textWidth(joined, size, bold) <= max) { current = joined; continue; }
    if (current) lines.push(current);
    current = "";
    // Una palabra más ancha que la caja se parte por letras.
    for (const char of word) {
      if (current && textWidth(current + char, size, bold) > max) { lines.push(current); current = ""; }
      current += char;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function ellipsis(text: string, size: number, bold: boolean, max: number, spacing = 0): string {
  let cut = text;
  while (cut && textWidth(`${cut}...`, size, bold, spacing) > max) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}...`;
}

/** Encoge hasta `min` y, si aun así no cabe, recorta con puntos suspensivos. */
export function fit(text: string, size: number, bold: boolean, max: number, min: number, spacing = 0) {
  let s = size;
  while (s > min && textWidth(text, s, bold, spacing) > max) s = Math.max(min, s - 0.25);
  return { size: s, text: textWidth(text, s, bold, spacing) <= max ? text : ellipsis(text, s, bold, max, spacing) };
}

export function qrPath(target: string): { modules: number; d: string } | null {
  try {
    const { modules } = QRCode.create(target, { errorCorrectionLevel: "M" });
    let d = "";
    for (let row = 0; row < modules.size; row += 1) {
      for (let col = 0; col < modules.size; col += 1) {
        if (!modules.get(row, col)) continue;
        const start = col;
        while (col + 1 < modules.size && modules.get(row, col + 1)) col += 1;
        d += `M${start} ${row}h${col - start + 1}v1h-${col - start + 1}z`;
      }
    }
    return { modules: modules.size, d };
  } catch {
    return null;
  }
}
