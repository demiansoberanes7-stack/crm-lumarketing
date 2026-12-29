import { safeFichaText } from "@/lib/catalog/ficha-text";
import { textWidth } from "./helvetica";
import { FLYER_MAX_FEATURES, priceLabel } from "./model";
import {
  cleanText, createPen, ellipsis, fit, FLYER_H, FLYER_W, GAP, ICONS, logoSize, mix, qrPath, textOn, W, wrap, X,
  type FlyerArt, type FlyerLayout,
} from "./pen";

/** Marco de los bloques de color y las fotos: lo que una impresora común alcanza a imprimir. */
const F = 14.4;
const FW = FLYER_W - F * 2;
const FH = FLYER_H - F * 2;
const EMPTY = "#e9ecf3";

type Pen = ReturnType<typeof createPen>;

/** Título de hasta `max` renglones: primero se encoge y, si no basta, se recorta. */
function titleBlock(value: string, size: number, min: number, width: number, max: number) {
  let s = size;
  const splits = () => value.split(" ").some((word) => textWidth(word, s, true) > width);
  let lines = wrap(value, s, true, width);
  while ((lines.length > max || splits()) && s > min) {
    s -= 0.5;
    lines = wrap(value, s, true, width);
  }
  const clipped = lines.length > max;
  if (clipped) lines = [...lines.slice(0, max - 1), ellipsis(lines[max - 1]!, s, true, width)];
  return { size: s, lines, clipped, height: lines.length * s * 1.1 };
}

function drawTitle({ text }: Pen, block: ReturnType<typeof titleBlock>, x: number, y: number, fill: string) {
  block.lines.forEach((row, i) => text(row, x, y + block.size * 0.85 + i * block.size * 1.1, block.size, { bold: true, fill }));
}

function chip({ ops, text }: Pen, value: string, x: number, y: number, fill: string, max: number) {
  const label = fit(value.toUpperCase(), 9, true, max - 18, 6, 0.6);
  ops.push({ kind: "rect", x, y, w: textWidth(label.text, label.size, true, 0.6) + 18, h: 17, r: 4, fill });
  text(label.text, x + 9, y + 11.8, label.size, { bold: true, fill: textOn(fill), spacing: 0.6 });
}

function photoBox({ ops, text }: Pen, art: FlyerArt, id: string | undefined, x: number, y: number, w: number, h: number) {
  if (id) ops.push({ kind: "photo", x, y, w, h, r: 8, photoId: id, background: art.background });
  else {
    ops.push({ kind: "rect", x, y, w, h, r: 8, fill: EMPTY });
    text("Sin fotos", x + w / 2, y + h / 2 + 3, 9, { fill: "#8a91a5", align: "center" });
  }
}

/** QR sobre su margen blanco, para que se lea encima de un color. */
function qrTile({ ops }: Pen, qr: NonNullable<ReturnType<typeof qrPath>>, x: number, y: number, size: number) {
  ops.push({ kind: "rect", x, y, w: size, h: size, r: 5, fill: "#ffffff" });
  ops.push({ kind: "qr", x: x + 4, y: y + 4, size: size - 8, modules: qr.modules, d: qr.d });
}

const featureList = (art: FlyerArt) => art.feat.split("\n").map((item) => safeFichaText(item)).filter(Boolean);
const paragraphs = (art: FlyerArt) => art.info.split("\n").map((item) => safeFichaText(item)).filter(Boolean);

/** La descripción usa la letra más grande que quepa en `height`; si ni la menor cabe, se recorta. */
function drawInfo({ text }: Pen, art: FlyerArt, x: number, y: number, width: number, height: number): boolean {
  let size = 11;
  const rows = () => paragraphs(art).flatMap((paragraph) => wrap(paragraph, size, false, width));
  while (size > 8.8 && rows().length * size * 1.3 > height) size = Math.max(8.8, size - 0.2);
  const lines = rows();
  const room = Math.max(0, Math.floor((height + 0.01) / (size * 1.3)));
  lines.slice(0, room).forEach((row, i) => {
    const last = i === room - 1 && lines.length > room;
    text(last ? ellipsis(row, size, false, width) : row, x, y + size + i * size * 1.3, size, { fill: mix(art.ink, art.background, 0.9) });
  });
  return lines.length > room;
}

/** «Portada»: la foto manda, el título va encima en un panel y el contacto en una franja al pie. */
export function coverLayout(art: FlyerArt): FlyerLayout {
  const v = cleanText(art);
  const { background, ink, c1, c2 } = art;
  const pen = createPen(ink);
  const { ops, text } = pen;
  const clipped: FlyerLayout["clipped"] = [];
  const on = textOn(c1);
  const gray = mix(ink, background, 0.65);
  const line = mix(ink, background, 0.16);

  // Si con un poco menos de tamaño cabe en un renglón, no se deja una palabra suelta en el segundo.
  const oneLine = titleBlock(v.title.toUpperCase(), 21, 17, W - 28, 1);
  const title = oneLine.clipped ? titleBlock(v.title.toUpperCase(), 21, 12, W - 28, 2) : oneLine;
  if (title.clipped) clipped.push("title");
  const hasPanel = title.lines.length > 0 || Boolean(v.loc);
  const panelTop = v.status ? 14 : 11;
  const panelH = hasPanel ? panelTop + title.height + (v.loc ? 15 : 0) + 9 : 0;
  const price = priceLabel(v.price);
  const features = featureList(art).slice(0, FLYER_MAX_FEATURES);
  if (featureList(art).length > FLYER_MAX_FEATURES) clipped.push("feat");
  const featureH = Math.ceil(features.length / 2) * 14;
  const infoLines = paragraphs(art).flatMap((paragraph) => wrap(paragraph, 8.8, false, W)).length;
  const qr = art.qr ? qrPath(art.qr) : null;
  const footH = v.adv || v.tel || v.email || qr ? 76 : 0;
  const footY = F + FH - footH;
  const limit = footY - (footH ? GAP + 2 : 0);

  // La foto toma lo que el resto deja libre, siempre en horizontal.
  const showPhoto = art.photoIds.length > 0 || art.keepGallery;
  const overlap = hasPanel ? 28 : 0;
  const rest = (hasPanel ? panelH + GAP + 2 : 0) + (price ? 40 + GAP : 0) + (art.specs.length ? 38 + GAP : 0) + (featureH ? featureH + GAP : 0) + infoLines * 11.44;
  const photoH = Math.min(228, Math.max(130, limit - F - rest + overlap - (hasPanel ? 0 : GAP)));

  let y = F;
  if (showPhoto) {
    const [first, second, third] = art.photoIds;
    const side = second ? (FW - 4) / 3 : 0;
    photoBox(pen, art, first, F, y, second ? FW - side - 4 : FW, photoH);
    if (second) {
      // La de abajo sigue detrás del panel: se reparte solo la parte que se ve.
      const top = third ? (photoH - overlap - 4) / 2 : photoH;
      photoBox(pen, art, second, F + FW - side, y, side, top);
      if (third) photoBox(pen, art, third, F + FW - side, y + top + 4, side, photoH - top - 4);
    }
  }

  // Marca y leyenda: sobre la foto en etiquetas; sin foto, como encabezado.
  const tagLines = v.tag ? wrap(v.tag.toUpperCase(), 7.5, true, 120).slice(0, 2) : [];
  const tagW = tagLines.length ? Math.max(...tagLines.map((row) => textWidth(row, 7.5, true))) + 18 : 0;
  const headY = y + 9;
  const headH = art.logo ? 40 : 26;
  if (art.logo) {
    const tile = art.logo.light ? c1 : showPhoto || background !== "#ffffff" ? "#ffffff" : null;
    const pad = tile ? 5 : 0;
    const size = logoSize(art.logo, W - (tagW ? tagW + 12 : 0) - pad * 2, headH - pad * 2);
    if (tile) ops.push({ kind: "rect", x: X, y: headY, w: size.w + pad * 2, h: headH, r: 6, fill: tile });
    ops.push({ kind: "logo", x: X + pad, y: headY + (headH - size.h) / 2, ...size, logoId: art.logo.id });
  } else if (v.brand) {
    const brand = fit(v.brand, showPhoto ? 15 : 22, true, W - (showPhoto ? 20 : 0) - (tagW ? tagW + 8 : 0), 7, 0.6);
    if (showPhoto) ops.push({ kind: "rect", x: X, y: headY, w: textWidth(brand.text, brand.size, true, 0.6) + 20, h: 26, r: 6, fill: background });
    text(brand.text, X + (showPhoto ? 10 : 0), headY + 13 + brand.size * 0.36, brand.size, { bold: true, fill: c1, spacing: 0.6 });
  }
  if (tagLines.length) {
    const h = tagLines.length * 9 + 8;
    const top = headY + (headH - h) / 2;
    ops.push({ kind: "rect", x: X + W - tagW, y: top, w: tagW, h, r: h / 2, fill: c1 });
    tagLines.forEach((row, i) => text(row, X + W - tagW / 2, top + 10.6 + i * 9, 7.5, { bold: true, fill: on, align: "center" }));
  }
  y = showPhoto ? F + photoH - overlap : headY + headH + (v.status ? 16 : GAP);

  if (hasPanel) {
    ops.push({ kind: "rect", x: X, y, w: W, h: panelH, r: 10, fill: c1 });
    if (v.status) chip(pen, v.status, X + 14, y - 9, c2, W - 28);
    drawTitle(pen, title, X + 14, y + panelTop, on);
    if (v.loc) {
      const top = y + panelTop + title.height + 2;
      ops.push({ kind: "icon", x: X + 14, y: top, size: 11, d: ICONS.pin, stroke: on, strokeWidth: 2 });
      const loc = fit(v.loc, 10, false, W - 28 - 15, 6.5);
      text(loc.text, X + 29, top + 9, loc.size, { fill: on });
    }
    y += panelH + GAP + 2;
  } else {
    if (v.status) chip(pen, v.status, X, y - 24, c2, W);
    if (showPhoto) y += GAP;
  }

  // Precio en letra grande, sin barra
  if (price) {
    const finLines = v.fin ? wrap(v.fin, 9, true, 128) : [];
    const shown = finLines.length > 3 ? [finLines[0]!, finLines[1]!, ellipsis(finLines[2]!, 9, true, 128)] : finLines;
    const finW = shown.length ? Math.max(...shown.map((row) => textWidth(row, 9, true))) + 12 : 0;
    if (shown.length) {
      ops.push({ kind: "rect", x: X + W - finW, y: y + 4, w: 3, h: 32, r: 1.5, fill: c2 });
      shown.forEach((row, i) => text(row, X + W - finW + 10, y + 23.2 + (i - (shown.length - 1) / 2) * 11, 9, { bold: true, fill: ink }));
    }
    const label = fit(v.pl.toUpperCase(), 8, true, W - finW - 10, 5.5, 0.8);
    text(label.text, X, y + 9, label.size, { bold: true, fill: gray, spacing: 0.8 });
    const curW = v.cur && /\d/.test(price) ? textWidth(v.cur, 10, true) + 5 : 0;
    const amount = fit(price, 28, true, W - finW - 10 - curW, 11);
    const baseline = v.pl ? y + 35 : y + 20 + amount.size * 0.36;
    const width = text(amount.text, X, baseline, amount.size, { bold: true, fill: c1 });
    if (curW) text(v.cur, X + width + 5, baseline, 10, { bold: true, fill: c1 });
    y += 40 + GAP;
  }

  // Datos entre dos líneas, el valor arriba
  if (art.specs.length) {
    const column = W / art.specs.length;
    for (const top of [y, y + 37]) ops.push({ kind: "rect", x: X, y: top, w: W, h: 1, fill: line });
    art.specs.forEach((spec, i) => {
      const center = X + column * (i + 0.5);
      const value = fit(safeFichaText(spec.value), 14, true, column - 5, 6.5);
      text(value.text, center, y + 18, value.size, { bold: true, align: "center" });
      const label = fit(safeFichaText(spec.label), 8, false, column - 5, 5.5);
      text(label.text, center, y + 30, label.size, { fill: gray, align: "center" });
    });
    y += 38 + GAP;
  }

  // Características en dos columnas
  const reserve = infoLines ? GAP + Math.min(2, infoLines) * 11.44 : 0;
  const rows = Math.max(0, Math.min(Math.ceil(features.length / 2), Math.floor((limit - reserve - y + 0.01) / 14)));
  const half = (W - 12) / 2;
  features.slice(0, rows * 2).forEach((feature, i) => {
    const x = X + (i % 2) * (half + 12);
    const top = y + Math.floor(i / 2) * 14;
    ops.push({ kind: "icon", x, y: top + 1, size: 10, d: ICONS.chk, stroke: c2, strokeWidth: 3.4 });
    const label = fit(feature, 9.5, true, half - 15, 6.5);
    text(label.text, x + 15, top + 9.4, label.size, { bold: true });
  });
  if (rows * 2 < features.length && !clipped.includes("feat")) clipped.push("feat");
  if (rows) y += rows * 14 + GAP;
  if (drawInfo(pen, art, X, y, W, limit - y)) clipped.push("info");

  if (footH) {
    ops.push({ kind: "rect", x: F, y: footY, w: FW, h: footH, r: 10, fill: c1 });
    const tile = 56;
    if (qr) {
      qrTile(pen, qr, X + W - tile, footY + 6, tile);
      const caption = fit(v.qrt.toUpperCase(), 6.5, true, tile + 8, 4.5);
      text(caption.text, Math.min(X + W - tile / 2, X + W - textWidth(caption.text, caption.size, true) / 2), footY + 70, caption.size, { bold: true, fill: on, align: "center" });
    }
    const width = W - (qr ? tile + 14 : 0);
    const contact = [
      { value: v.adv ? v.lbl.toUpperCase() : "", size: 7.5, bold: true, spacing: 0.8, lead: 11 },
      { value: v.adv, size: 15, bold: true, spacing: 0, lead: 17 },
      { value: v.tel, size: 15, bold: true, spacing: 0, lead: 18 },
      { value: v.email, size: 8.5, bold: false, spacing: 0, lead: 12 },
    ].filter((row) => row.value);
    let top = footY + (footH - contact.reduce((sum, row) => sum + row.lead, 0)) / 2;
    for (const row of contact) {
      const icon = row.value === v.tel ? 17 : 0;
      const fitted = fit(row.value, row.size, row.bold, width - icon, 5.5, row.spacing);
      if (icon) ops.push({ kind: "icon", x: X, y: top + 3, size: 12, d: ICONS.tel, stroke: on, strokeWidth: 2 });
      text(fitted.text, X + icon, top + row.lead * 0.8, fitted.size, { bold: row.bold, fill: on, spacing: row.spacing });
      top += row.lead;
    }
  }
  return { ops, clipped };
}

/** «Lateral»: columna de color con marca, datos, contacto y QR; a la derecha, foto y texto. */
export function sideLayout(art: FlyerArt): FlyerLayout {
  const v = cleanText(art);
  const { background, ink, c1, c2 } = art;
  const pen = createPen(ink);
  const { ops, text } = pen;
  const clipped: FlyerLayout["clipped"] = [];
  const on = textOn(c1);
  const soft = mix(on, c1, 0.3);
  const gray = mix(ink, background, 0.65);

  // ── Columna ──
  const colW = 130;
  const cx = F + 12;
  const cw = colW - 24;
  ops.push({ kind: "rect", x: F, y: F, w: colW, h: FH, r: 12, fill: c1 });
  let y = F + 14;
  const brand = titleBlock(art.logo ? "" : v.brand, 21, 9, cw, 3);
  drawTitle(pen, brand, cx, y, on);
  y += brand.height;
  if (art.logo) {
    const pad = art.logo.light ? 0 : 6;
    const size = logoSize(art.logo, cw - pad * 2, 64);
    if (pad) ops.push({ kind: "rect", x: cx, y, w: cw, h: size.h + pad * 2, r: 7, fill: "#ffffff" });
    ops.push({ kind: "logo", x: cx + (pad ? (cw - size.w) / 2 : 0), y: y + pad, ...size, logoId: art.logo.id });
    y += size.h + pad * 2;
  }
  if (v.tag) {
    if (brand.lines.length || art.logo) y += 5;
    const rows = wrap(v.tag, 8.5, false, cw);
    const shown = rows.length > 3 ? [...rows.slice(0, 2), ellipsis(rows[2]!, 8.5, false, cw)] : rows;
    shown.forEach((row, i) => text(row, cx, y + 8 + i * 10.5, 8.5, { fill: on }));
    y += shown.length * 10.5;
  }
  if (y > F + 14) {
    ops.push({ kind: "rect", x: cx, y: y + 8, w: 28, h: 3, r: 1.5, fill: c2 });
    y += 20;
  }

  // El contacto va anclado abajo.
  const qr = art.qr ? qrPath(art.qr) : null;
  const name = titleBlock(v.adv, 13, 8, cw, 2);
  const contactH = (v.adv ? 11 + name.height + 2 : 0) + (v.tel ? 17 : 0) + (v.email ? 11 : 0);
  const tile = 86;
  let foot = F + FH - 12 - contactH - (qr ? tile + (v.qrt ? 12 : 0) + 8 : 0);
  const columnEnd = foot - (contactH || qr ? 12 : 0);
  if (contactH || qr) ops.push({ kind: "rect", x: cx, y: foot - 9, w: cw, h: 1, fill: soft });
  if (qr) {
    qrTile(pen, qr, cx, foot, tile);
    foot += tile;
    if (v.qrt) {
      const caption = fit(v.qrt.toUpperCase(), 7.5, true, cw, 4.5);
      text(caption.text, cx, foot + 10, caption.size, { bold: true, fill: on });
      foot += 12;
    }
    foot += 8;
  }
  if (v.adv) {
    const label = fit(v.lbl.toUpperCase(), 7, true, cw, 5, 0.8);
    text(label.text, cx, foot + 7, label.size, { bold: true, fill: on, spacing: 0.8 });
    drawTitle(pen, name, cx, foot + 11, on);
    foot += 11 + name.height + 2;
  }
  if (v.tel) {
    ops.push({ kind: "icon", x: cx, y: foot + 2, size: 11, d: ICONS.tel, stroke: on, strokeWidth: 2 });
    const tel = fit(v.tel, 12.5, true, cw - 15, 6);
    text(tel.text, cx + 15, foot + 12, tel.size, { bold: true, fill: on });
    foot += 17;
  }
  if (v.email) {
    const email = fit(v.email, 8, false, cw, 4.5);
    text(email.text, cx, foot + 8, email.size, { fill: on });
  }

  // Datos en lista. Sin datos, las características ocupan ese lugar.
  const features = featureList(art);
  let inColumn = 0;
  if (art.specs.length) {
    const step = Math.min(34, (columnEnd - y) / art.specs.length);
    art.specs.forEach((spec, i) => {
      const top = y + i * step;
      const inset = spec.icon ? 25 : 0;
      if (spec.icon) ops.push({ kind: "icon", x: cx, y: top + 3, size: 18, d: ICONS[spec.icon], stroke: on, strokeWidth: 1.7 });
      const value = fit(safeFichaText(spec.value), 14, true, cw - inset, 7);
      text(value.text, cx + inset, top + 12, value.size, { bold: true, fill: on });
      const label = fit(safeFichaText(spec.label), 8, false, cw - inset, 5.5);
      text(label.text, cx + inset, top + 22, label.size, { fill: on });
    });
  } else {
    for (const feature of features.slice(0, FLYER_MAX_FEATURES)) {
      const rows = wrap(feature, 9, true, cw - 14);
      const shown = rows.length > 2 ? [rows[0]!, ellipsis(rows[1]!, 9, true, cw - 14)] : rows;
      if (y + shown.length * 11 > columnEnd) break;
      ops.push({ kind: "icon", x: cx, y: y + 0.5, size: 9, d: ICONS.chk, stroke: on, strokeWidth: 3.4 });
      shown.forEach((row, i) => text(row, cx + 14, y + 8.2 + i * 11, 9, { bold: true, fill: on }));
      y += shown.length * 11 + 5;
      inColumn += 1;
    }
    if (inColumn < features.length) clipped.push("feat");
  }

  // ── Foto y texto ──
  const x = F + colW + 14;
  const w = F + FW - x;
  const bottom = F + FH;
  y = F;
  if (art.photoIds.length > 0 || art.keepGallery) {
    const [first, second, third] = art.photoIds;
    photoBox(pen, art, first, x, y, w, 146);
    if (v.status) chip(pen, v.status, x + 8, y + 8, c2, w - 16);
    y += 146;
    if (second) {
      const each = third ? (w - 4) / 2 : w;
      photoBox(pen, art, second, x, y + 4, each, 72);
      if (third) photoBox(pen, art, third, x + each + 4, y + 4, each, 72);
      y += 76;
    }
    y += 12;
  } else if (v.status) {
    chip(pen, v.status, x, y, c2, w);
    y += 27;
  }

  const title = titleBlock(v.title, 23, 12, w, 3);
  if (title.clipped) clipped.push("title");
  drawTitle(pen, title, x, y, ink);
  y += title.height + (title.lines.length ? 3 : 0);
  if (v.loc) {
    const rows = wrap(v.loc, 10, false, w - 15);
    const shown = rows.length > 2 ? [rows[0]!, ellipsis(rows[1]!, 10, false, w - 15)] : rows;
    ops.push({ kind: "icon", x, y: y + 1, size: 11, d: ICONS.pin, stroke: c2, strokeWidth: 2 });
    shown.forEach((row, i) => text(row, x + 15, y + 10 + i * 12, 10, { fill: gray }));
    y += shown.length * 12 + 3;
  }
  y += 7;

  const price = priceLabel(v.price);
  if (price) {
    const finLines = v.fin ? wrap(v.fin, 9, true, w - 24) : [];
    const shown = finLines.length > 2 ? [finLines[0]!, ellipsis(finLines[1]!, 9, true, w - 24)] : finLines;
    const h = (v.pl ? 13 : 3) + 34 + (shown.length ? shown.length * 11 + 3 : 0);
    const onAccent = textOn(c2);
    ops.push({ kind: "rect", x, y, w, h, r: 10, fill: c2 });
    const label = fit(v.pl.toUpperCase(), 8, true, w - 24, 5.5, 0.8);
    text(label.text, x + 12, y + 15, label.size, { bold: true, fill: onAccent, spacing: 0.8 });
    const curW = v.cur && /\d/.test(price) ? textWidth(v.cur, 10, true) + 5 : 0;
    const amount = fit(price, 25, true, w - 24 - curW, 9);
    const baseline = y + (v.pl ? 13 : 3) + 25;
    const width = text(amount.text, x + 12, baseline, amount.size, { bold: true, fill: onAccent });
    if (curW) text(v.cur, x + 12 + width + 5, baseline, 10, { bold: true, fill: onAccent });
    shown.forEach((row, i) => text(row, x + 12, baseline + 14 + i * 11, 9, { bold: true, fill: onAccent }));
    y += h + 10;
  }

  if (art.specs.length && features.length) {
    const infoLines = paragraphs(art).flatMap((paragraph) => wrap(paragraph, 8.8, false, w)).length;
    const end = bottom - (infoLines ? 7 + Math.min(2, infoLines) * 11.44 : 0);
    // Dos columnas si todas caben así; si no, una por renglón.
    const half = (w - 10) / 2;
    const columns = features.every((feature) => textWidth(feature, 9.5, true) <= half - 14) ? 2 : 1;
    const width = columns === 2 ? half : w;
    let drawn = 0;
    for (const feature of features.slice(0, FLYER_MAX_FEATURES)) {
      const top = y + Math.floor(drawn / columns) * 14.5;
      if (top + 12 > end) break;
      const left = x + (drawn % columns) * (half + 10);
      ops.push({ kind: "icon", x: left, y: top + 1, size: 10, d: ICONS.chk, stroke: c2, strokeWidth: 3.4 });
      const label = fit(feature, 9.5, true, width - 14, 6.5);
      text(label.text, left + 14, top + 9.4, label.size, { bold: true });
      drawn += 1;
    }
    if (drawn < features.length) clipped.push("feat");
    if (drawn) y += Math.ceil(drawn / columns) * 14.5 + 7;
  }
  if (drawInfo(pen, art, x, y, w, bottom - y)) clipped.push("info");
  return { ops, clipped };
}
