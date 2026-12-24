/** Arma la presentación interactiva en un solo archivo, sin internet ni conexión con el CRM. Uso: node construir-web.mjs */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import * as contenido from "./contenido.mjs";
import { MODULOS } from "./modulos.mjs";
import { SHOTS } from "./pantallas.mjs";
const aqui = dirname(fileURLToPath(import.meta.url)), raiz = join(aqui, ".."), caps = join(raiz, "capturas");
const lee = (f) => readFileSync(join(aqui, f), "utf8");
const b64 = (tipo, b) => `data:${tipo};base64,${b.toString("base64")}`;
const FOTOS = {};
for (const [id, s] of Object.entries(SHOTS)) {
  const { data, info } = await sharp(join(caps, `${id}.jpg`)).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
  FOTOS[id] = { titulo: s.title, w: info.width, h: info.height, angosta: !!s.mobile, marcas: s.marks.map(([, t]) => t), src: b64("image/webp", data) };
}
for (const [id] of contenido.SIMULACIONES) FOTOS[id].practica = b64("image/webp", await sharp(join(caps, "practica", `${id}.jpg`)).webp({ quality: 78 }).toBuffer());
const datos = { ...contenido, MODULOS, FOTOS, MARCAS: JSON.parse(readFileSync(join(caps, "marcas.json"), "utf8")), ICONOS: JSON.parse(lee("recursos/iconos.json")) };
const css = lee("web.css").replace("__F400__", b64("font/woff2", readFileSync(join(aqui, "recursos/poppins-latin-400-normal.woff2")))).replace("__F600__", b64("font/woff2", readFileSync(join(aqui, "recursos/poppins-latin-600-normal.woff2"))));
const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Capacitación ARVEO CRM</title>
<meta name="description" content="Curso interactivo para aprender a usar ARVEO CRM: módulos, procesos, ejercicios y evaluación.">
<style>${css}</style>
</head>
<body>
<div class="barra"><button class="icono" id="abrir" type="button" aria-label="Abrir el índice">${datos.ICONOS.Menu}</button><span class="donde" id="donde"></span><span class="avance" id="avance"></span></div>
<button class="velo" type="button" aria-label="Cerrar el índice" tabindex="-1"></button>
<div class="caja">
<aside class="menu"><span class="logo"><img alt="ARVEO" src="${b64("image/png", readFileSync(join(aqui, "recursos/logo.png")))}"></span><label>Mi perfil<select id="perfil"></select></label><nav id="nav" aria-label="Índice del curso"></nav></aside>
<main></main>
</div>
<dialog aria-label="Pantalla ampliada"></dialog>
<script>const DATOS=${JSON.stringify(datos).replaceAll("<", "\\u003c")};
${lee("web.js")}</script>
</body>
</html>
`;
writeFileSync(join(raiz, "presentacion-interactiva/index.html"), html);
console.log(`presentacion-interactiva/index.html: ${(html.length / 1e6).toFixed(1)} MB`);
