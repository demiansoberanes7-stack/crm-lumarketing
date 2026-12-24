/** Toma las capturas de `pantallas.mjs` en la copia local y dibuja los números. Uso: node capturar.mjs <carpeta> [id,id] */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import sharp from "sharp";
import { BASE, EMAILS, PASSWORD } from "./datos.mjs";
import { SHOTS } from "./pantallas.mjs";
import { SIMULACIONES } from "./contenido.mjs";
const [out, only] = process.argv.slice(2);
mkdirSync(`${out}/practica`, { recursive: true });
// Lugar de cada número, en fracción de la imagen: lo usan los ejercicios de «toca la pantalla».
const placesFile = `${out}/marcas.json`;
const places = existsSync(placesFile) ? JSON.parse(readFileSync(placesFile, "utf8")) : {};
const browser = await chromium.launch();
const contexts = {};
async function contextFor(who, mobile) {
  const key = `${who}${mobile}`;
  if (contexts[key]) return contexts[key];
  const c = await browser.newContext({ viewport: mobile ? { width: 390, height: 800 } : { width: 1360, height: 850 }, deviceScaleFactor: mobile ? 2 : 1.5, locale: "es-MX", timezoneId: "America/Tijuana", reducedMotion: "reduce", isMobile: !!mobile, hasTouch: !!mobile });
  c.setDefaultTimeout(8000);
  if (who) await c.request.post(`${BASE}/api/auth/sign-in/email`, { headers: { origin: BASE }, data: { email: EMAILS[who], password: PASSWORD } });
  return (contexts[key] = c);
}
let bad = 0;
for (const [id, s] of Object.entries(SHOTS)) {
  if (only && !only.split(",").includes(id)) continue;
  const p = await (await contextFor(s.who === undefined ? "direccion" : s.who, s.mobile)).newPage();
  try {
    if (s.h) await p.setViewportSize({ width: 1360, height: s.h });
    await p.goto(BASE + s.url, { waitUntil: "load" });
    await p.waitForTimeout(1100);
    if (s.do) { await s.do(p); await p.waitForTimeout(800); }
    const boxes = [];
    for (const [i, [find, label]] of s.marks.entries()) {
      const box = await find(p).boundingBox({ timeout: 2500 }).catch(() => null);
      const view = p.viewportSize();
      if (!box || box.y + box.height < 0 || box.y > view.height || box.x > view.width) { bad += 1; console.log("SIN MARCA", id, i + 1, label.slice(0, 40), box && Math.round(box.y)); boxes.push(null); } else boxes.push(box);
    }
    const seen = boxes.filter(Boolean), v = p.viewportSize();
    const x = Math.max(0, Math.min(...seen.map((b) => b.x)) - s.crop), y = Math.max(0, Math.min(...seen.map((b) => b.y)) - s.crop);
    const clip = s.crop ? { x, y, width: Math.min(v.width, Math.max(...seen.map((b) => b.x + b.width)) + s.crop) - x, height: Math.min(v.height, Math.max(...seen.map((b) => b.y + b.height)) + s.crop / 2) - y } : undefined;
    const area = clip ?? { x: 0, y: 0, ...v };
    places[id] = boxes.map((b) => b && [(b.x - area.x) / area.width, (b.y - area.y) / area.height, b.width / area.width, b.height / area.height].map((n) => Math.round(n * 1e4) / 1e4));
    if (SIMULACIONES.some(([shot]) => shot === id)) await sharp(await p.screenshot({ clip })).jpeg({ quality: 80, mozjpeg: true }).toFile(`${out}/practica/${id}.jpg`);
    await p.evaluate((list) => {
      for (const [i, b] of list.entries()) {
        if (!b) continue;
        const frame = document.createElement("div");
        frame.style.cssText = `position:fixed;z-index:99999;pointer-events:none;left:${b.x - 4}px;top:${b.y - 4}px;width:${b.width + 8}px;height:${b.height + 8}px;border:3px solid #c8102e;border-radius:10px`;
        const n = document.createElement("div");
        n.textContent = String(i + 1);
        // En la esquina, casi todo por fuera: así no tapa la primera letra ni el botón vecino.
        const left = Math.max(b.x - 20, 2), top = Math.max(Math.min(b.y - 20, innerHeight - 28), 2);
        n.style.cssText = `position:fixed;z-index:100000;pointer-events:none;left:${left}px;top:${top}px;width:24px;height:24px;border-radius:50%;background:#c8102e;color:#fff;font:700 14px/24px Arial;text-align:center;box-shadow:0 0 0 2px #fff`;
        document.body.append(frame, n);
      }
    }, boxes);
    const png = await p.screenshot({ clip });
    await sharp(png).jpeg({ quality: 82, mozjpeg: true }).toFile(`${out}/${id}.jpg`);
  } catch (e) { bad += 1; console.log("ERROR", id, e.message.split("\n")[0]); }
  await p.close();
}
await browser.close();
writeFileSync(placesFile, JSON.stringify(places, null, 1) + "\n");
console.log(bad ? `${bad} por corregir` : "todas las capturas listas");
