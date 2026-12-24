import QRCode from "qrcode";
import { safeFichaText } from "@/lib/catalog/ficha-text";
import { FREE_FLYER_SPECS, type FreeFlyer } from "./free";
import { textWidth } from "./helvetica";
import { FLYER_MAX_FEATURES, priceLabel, qrTarget, whatsappLink, type FlyerDoc } from "./model";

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

const X = 25;
const W = FLYER_W - X * 2;
const BOTTOM = FLYER_H - 14.4;
const GAP = 6;
const INK = "#141824";

export type FlyerOp =
  | { kind: "rect"; x: number; y: number; w: number; h: number; r?: number; fill?: string; stroke?: string; strokeWidth?: number }
  | { kind: "text"; x: number; y: number; text: string; size: number; bold: boolean; fill: string; spacing: number; width: number }
  | { kind: "icon"; x: number; y: number; size: number; d: string; stroke: string; strokeWidth: number }
  | { kind: "photo"; x: number; y: number; w: number; h: number; r: number; photoId: string; background: string }
  | { kind: "qr"; x: number; y: number; size: number; modules: number; d: string };

export type FlyerLayout = { ops: FlyerOp[]; clipped: Array<"title" | "feat" | "info"> };

const ICONS = {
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

const STATS = [
  ["ter", "Terreno"], ["con", "Constr."], ["rec", "Recám."], ["ban", "Baños"], ["aut", "Autos"], ["niv", "Niveles"],
] as const;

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
  /** Una sola foto cuadrada, tan grande como lo permita el texto. */
  square: boolean;
  qr: string;
};

export function propertyArt(doc: FlyerDoc): FlyerArt {
  const v = doc.values;
  return {
    ...v, lbl: "Asesor", background: "#ffffff", ink: INK, photoIds: doc.photoIds, keepGallery: true, square: false, qr: qrTarget(doc),
    // Una ficha sin ningún dato (un producto, un terreno sin medir) no deja una caja de guiones.
    specs: STATS.some(([key]) => v[key]) ? STATS.map(([key, label]) => ({ label, value: v[key] || "-", icon: key })) : [],
  };
}

export function freeArt(flyer: FreeFlyer): FlyerArt {
  return {
    ...flyer, photoIds: flyer.photo ? [flyer.photo] : [], keepGallery: false, square: Boolean(flyer.photo) && flyer.photoShape === "square", qr: whatsappLink(flyer.tel),
    specs: flyer.specs.slice(0, FREE_FLYER_SPECS).filter((spec) => spec.label.trim() || spec.value.trim()),
  };
}

function channels(color: string): [number, number, number] {
  return [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as [number, number, number];
}

/** Mezcla con el fondo: `amount` 0 = el fondo, 1 = el color. */
function mix(color: string, background: string, amount: number): string {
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

function wrap(text: string, size: number, bold: boolean, max: number): string[] {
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

function ellipsis(text: string, size: number, bold: boolean, max: number, spacing = 0): string {
  let cut = text;
  while (cut && textWidth(`${cut}...`, size, bold, spacing) > max) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}...`;
}

/** Encoge hasta `min` y, si aun así no cabe, recorta con puntos suspensivos. */
function fit(text: string, size: number, bold: boolean, max: number, min: number, spacing = 0) {
  let s = size;
  while (s > min && textWidth(text, s, bold, spacing) > max) s = Math.max(min, s - 0.25);
  return { size: s, text: textWidth(text, s, bold, spacing) <= max ? text : ellipsis(text, s, bold, max, spacing) };
}

function qrPath(target: string): { modules: number; d: string } | null {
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

const GALLERY_H = 139.2;

export function layoutFlyer(art: FlyerArt): FlyerLayout {
  const wide = draw(art, GALLERY_H);
  if (!art.square) return wide;
  // Lo que el texto deja libre se le da a la foto, sin pasar del ancho del volante.
  return draw(art, Math.min(W, GALLERY_H + Math.max(0, wide.free - 1)));
}

function draw(raw: FlyerArt, galleryH: number): FlyerLayout & { free: number } {
  const v = Object.fromEntries(TEXT_KEYS.map((key) => [key, safeFichaText(raw[key])])) as Record<(typeof TEXT_KEYS)[number], string>;
  const { background, ink } = raw;
  const gray = mix(ink, background, 0.65);
  const line = mix(ink, background, 0.14);
  const soft = mix(ink, background, 0.05);
  const ops: FlyerOp[] = [];
  const clipped: FlyerLayout["clipped"] = [];

  const text = (value: string, x: number, y: number, size: number, options: { bold?: boolean; fill?: string; spacing?: number; align?: "left" | "center" | "right" } = {}) => {
    if (!value) return 0;
    const { bold = false, fill = ink, spacing = 0, align = "left" } = options;
    // El espaciado de la última letra no se ve: se descuenta al alinear.
    const width = textWidth(value, size, bold, spacing) - spacing;
    ops.push({ kind: "text", x: align === "left" ? x : align === "center" ? x - width / 2 : x - width, y, text: value, size, bold, fill, spacing, width });
    return width;
  };

  // Barra superior de dos colores
  ops.push({ kind: "rect", x: X, y: 9.6, w: W, h: 4, r: 2, fill: raw.c2 });
  ops.push({ kind: "rect", x: X, y: 9.6, w: W * 0.7, h: 4, r: 2, fill: raw.c1 });

  // Marca y leyenda
  let y = 25;
  const tagLines = v.tag ? wrap(v.tag.toUpperCase(), 7.5, true, 130).slice(0, 2) : [];
  const tagW = tagLines.length ? Math.max(...tagLines.map((line) => textWidth(line, 7.5, true))) + 20 : 0;
  if (tagLines.length) {
    const tagH = tagLines.length * 8.8 + 7;
    const tagY = y + (24 - tagH) / 2;
    ops.push({ kind: "rect", x: X + W - tagW, y: tagY, w: tagW, h: tagH, r: tagH / 2, fill: background, stroke: raw.c1, strokeWidth: 1.4 });
    tagLines.forEach((line, i) => text(line, X + W - tagW / 2, tagY + 10 + i * 8.8, 7.5, { bold: true, fill: raw.c1, align: "center" }));
  }
  if (v.brand) {
    ops.push({ kind: "rect", x: X, y, w: 24, h: 24, r: 7, fill: raw.c1 });
    text(v.brand[0]!.toUpperCase(), X + 12, y + 17, 14, { bold: true, fill: textOn(raw.c1), align: "center" });
    const brand = fit(v.brand, 22, true, W - 30 - (tagW ? tagW + 8 : 0), 11, 0.8);
    text(brand.text, X + 30, y + 12 + brand.size * 0.36, brand.size, { bold: true, fill: raw.c1, spacing: 0.8 });
  }
  y += 24 + GAP;

  // Fotos: una ocupa todo; dos, lado a lado; tres, una grande y dos chicas.
  const showGallery = raw.photoIds.length > 0 || raw.keepGallery;
  const photoX = raw.square ? X + (W - galleryH) / 2 : X;
  const big = (W - 4) * (2 / 3);
  const small = W - 4 - big;
  const half = (galleryH - 4) / 2;
  const [first, second, third] = raw.photoIds;
  const photo = (photoId: string, x: number, py: number, w: number, h: number) => ops.push({ kind: "photo", x, y: py, w, h, r: 6, photoId, background });
  if (!showGallery) {
    // El estatus queda como etiqueta suelta sobre el título.
  } else if (!first) {
    ops.push({ kind: "rect", x: X, y, w: W, h: galleryH, r: 6, fill: "#e9ecf3" });
    text("Sin fotos", X + W / 2, y + galleryH / 2 + 3, 9, { fill: "#8a91a5", align: "center" });
  } else if (!second) {
    photo(first, photoX, y, raw.square ? galleryH : W, galleryH);
  } else {
    photo(first, X, y, big, galleryH);
    photo(second, X + big + 4, y, small, third ? half : galleryH);
    if (third) photo(third, X + big + 4, y + half + 4, small, half);
  }
  if (v.status) {
    const status = v.status.toUpperCase();
    const width = textWidth(status, 9, true, 0.6) + 18;
    const inset = showGallery ? 6 : 0;
    ops.push({ kind: "rect", x: photoX + inset, y: y + inset, w: width, h: 16.5, r: 4, fill: raw.c2 });
    text(status, photoX + inset + 9, y + inset + 11.5, 9, { bold: true, fill: textOn(raw.c2), spacing: 0.6 });
  }
  if (showGallery) y += galleryH + GAP;
  else if (v.status) y += 16.5 + GAP;

  // Título y ubicación
  const title = v.title.toUpperCase();
  let titleSize = 17;
  let titleLines = wrap(title, titleSize, true, W);
  while (titleLines.length > 2 && titleSize > 12) {
    titleSize -= 0.5;
    titleLines = wrap(title, titleSize, true, W);
  }
  if (titleLines.length > 2) {
    clipped.push("title");
    titleLines = [titleLines[0]!, ellipsis(titleLines[1]!, titleSize, true, W)];
  }
  for (const row of titleLines) {
    text(row, X, y + titleSize * 0.85, titleSize, { bold: true });
    y += titleSize * 1.08;
  }
  if (v.loc) {
    y += 2;
    ops.push({ kind: "icon", x: X, y, size: 11, d: ICONS.pin, stroke: raw.c2, strokeWidth: 2 });
    const loc = fit(v.loc.toUpperCase(), 10, false, W - 14, 7);
    text(loc.text, X + 14, y + 9, loc.size, { fill: gray });
    y += 11.5;
  }
  y += GAP;

  // Precio y financiamiento
  const price = priceLabel(v.price);
  if (price) {
    const h = 42;
    const on = textOn(raw.c1);
    ops.push({ kind: "rect", x: X, y, w: W, h, r: 10, fill: raw.c1 });
    let finW = 0;
    if (v.fin) {
      const finLines = wrap(v.fin.toUpperCase(), 8, true, 122);
      const shown = finLines.length > 3 ? [finLines[0]!, finLines[1]!, ellipsis(finLines[2]!, 8, true, 122)] : finLines;
      finW = Math.max(...shown.map((line) => textWidth(line, 8, true))) + 20;
      ops.push({ kind: "rect", x: X + W - 12 - finW + 10, y: y + 7, w: 1, h: h - 14, fill: mix(raw.c1, "#ffffff", 0.6) });
      shown.forEach((line, i) => text(line, X + W - 12, y + h / 2 + 3 + (i - (shown.length - 1) / 2) * 10, 8, { bold: true, fill: on, align: "right" }));
    }
    const room = W - 24 - finW - (finW ? 6 : 0);
    text(v.pl.toUpperCase(), X + 12, y + 14, 8.5, { bold: true, fill: on, spacing: 0.8 });
    const curW = v.cur ? textWidth(v.cur, 10, true) + 4 : 0;
    const amount = fit(price, 21, true, room - curW, 11);
    const baseline = v.pl ? y + 34 : y + h / 2 + amount.size * 0.36;
    const amountW = text(amount.text, X + 12, baseline, amount.size, { bold: true, fill: on });
    if (/\d/.test(price)) text(v.cur, X + 12 + amountW + 4, baseline, 10, { bold: true, fill: on });
    y += h + GAP;
  }

  if (raw.specs.length) {
    const h = 47;
    const column = W / raw.specs.length;
    ops.push({ kind: "rect", x: X + 0.5, y: y + 0.5, w: W - 1, h: h - 1, r: 10, fill: soft, stroke: line, strokeWidth: 1 });
    raw.specs.forEach((spec, i) => {
      const center = X + column * (i + 0.5);
      const top = spec.icon ? y : y - 8;
      if (i > 0) ops.push({ kind: "rect", x: X + column * i, y: y + 5, w: 1, h: h - 10, fill: line });
      if (spec.icon) ops.push({ kind: "icon", x: center - 7, y: y + 5, size: 14, d: ICONS[spec.icon], stroke: raw.c1, strokeWidth: 1.7 });
      const label = fit(safeFichaText(spec.label).toUpperCase(), 7.5, false, column - 5, 5.5);
      text(label.text, center, top + 27, label.size, { fill: gray, align: "center" });
      const value = fit(safeFichaText(spec.value), 11.5, true, column - 5, 6.5);
      text(value.text, center, top + 40, value.size, { bold: true, align: "center" });
    });
    y += h + GAP;
  }

  // El pie va anclado abajo; características y descripción se reparten lo que quede.
  const qr = raw.qr ? qrPath(raw.qr) : null;
  const hasFooter = Boolean(v.adv || v.tel || v.email || qr);
  const footH = hasFooter ? 65 : 0;
  const footY = BOTTOM - footH;
  const limit = footY - (hasFooter ? GAP : 0);

  const features = raw.feat.split("\n").map((item) => safeFichaText(item).toUpperCase()).filter(Boolean);
  const infoParagraphs = raw.info.split("\n").map((item) => safeFichaText(item)).filter(Boolean);
  const infoLines = infoParagraphs.flatMap((paragraph) => wrap(paragraph, 8.8, false, W));
  // A la descripción siempre se le guardan sus dos primeros renglones.
  const chipsLimit = limit - (infoLines.length ? GAP + Math.min(2, infoLines.length) * 11.4 : 0);
  let chipX = X;
  let chipY = y;
  let drawn = 0;
  for (const feature of features.slice(0, FLYER_MAX_FEATURES)) {
    const label = fit(feature, 8, true, W - 24, 6.5);
    const width = textWidth(label.text, label.size, true) + 24;
    if (chipX > X && chipX + width > X + W) { chipX = X; chipY += 17; }
    if (chipY + 14 > chipsLimit) break;
    ops.push({ kind: "rect", x: chipX, y: chipY, w: width, h: 14, r: 7, fill: mix(raw.c1, background, 0.09) });
    ops.push({ kind: "icon", x: chipX + 6, y: chipY + 3, size: 8, d: ICONS.chk, stroke: raw.c2, strokeWidth: 3 });
    text(label.text, chipX + 17, chipY + 9.9, label.size, { bold: true, fill: raw.c1 });
    chipX += width + 4;
    drawn += 1;
  }
  if (drawn < features.length) clipped.push("feat");
  if (drawn) y = chipY + 14 + GAP;

  const room = Math.max(0, Math.floor((limit - y + 0.01) / 11.4));
  infoLines.slice(0, room).forEach((row, i) => {
    const last = i === room - 1 && infoLines.length > room;
    text(last ? ellipsis(row, 8.8, false, W) : row, X, y + 8.6 + i * 11.4, 8.8, { fill: mix(ink, background, 0.9) });
  });
  if (infoLines.length > room) clipped.push("info");
  const free = limit - (infoLines.length ? y + infoLines.length * 11.4 : y - GAP);

  // Asesor y QR
  if (hasFooter) {
    ops.push({ kind: "rect", x: X, y: footY, w: W, h: 1.5, fill: line });
    const top = footY + 7.5;
    if (qr) {
      const size = 47;
      // Sobre un fondo de color, el código necesita su margen blanco para leerse.
      if (background !== "#ffffff") ops.push({ kind: "rect", x: X + W - size - 3, y: top - 3, w: size + 3, h: size + 6, r: 3, fill: "#ffffff" });
      ops.push({ kind: "qr", x: X + W - size, y: top, size, modules: qr.modules, d: qr.d });
      const caption = fit(v.qrt.toUpperCase(), 6.5, true, 64, 5);
      const wide = textWidth(caption.text, caption.size, true) > size;
      text(caption.text, wide ? X + W : X + W - size / 2, top + size + 8, caption.size, { bold: true, fill: gray, align: wide ? "right" : "center" });
    }
    const left = v.adv ? X + 38 : X;
    const width = X + W - (qr ? 64 : 0) - left;
    if (v.adv) {
      ops.push({ kind: "rect", x: X, y: top + 10, w: 30, h: 30, r: 15, fill: raw.c2 });
      const initials = v.adv.split(" ").slice(0, 2).map((word) => word[0]).join("").toUpperCase();
      text(initials, X + 15, top + 29.6, 13, { bold: true, fill: textOn(raw.c2), align: "center" });
      const label = fit(v.lbl.toUpperCase(), 7.5, true, width, 5.5, 0.8);
      text(label.text, left, top + 8, label.size, { bold: true, fill: raw.c1, spacing: 0.8 });
      const name = fit(v.adv, 12.5, true, width, 8);
      text(name.text, left, top + 21, name.size, { bold: true });
    }
    if (v.tel) {
      ops.push({ kind: "icon", x: left, y: top + 26, size: 12, d: ICONS.tel, stroke: raw.c1, strokeWidth: 2 });
      const tel = fit(v.tel, 13, true, width - 16, 8);
      text(tel.text, left + 16, top + 36.6, tel.size, { bold: true, fill: raw.c1 });
    }
    if (v.email) {
      const email = fit(v.email, 8, false, width, 5.5);
      text(email.text, left, top + (v.tel ? 48.5 : 33), email.size, { fill: gray });
    }
  }
  return { ops, clipped, free };
}
