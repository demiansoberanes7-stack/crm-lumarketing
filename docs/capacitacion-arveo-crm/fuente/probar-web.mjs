/** Recorre la presentación interactiva como lo haría una persona, en computadora y celular. Uso: node probar-web.mjs [computadora|celular] */
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { FINAL, ORDENAR, SIMULACIONES } from "./contenido.mjs";
import { MODULOS } from "./modulos.mjs";
const url = pathToFileURL(process.env.PRESENTACION ?? join(dirname(fileURLToPath(import.meta.url)), "../presentacion-interactiva/index.html")).href;
const fallas = [], falla = (t) => fallas.push(t);
const browser = await chromium.launch();
let vistas = 0, preguntas = 0;
for (const [equipo, viewport] of Object.entries({ computadora: { width: 1360, height: 850 }, celular: { width: 390, height: 800 } }).filter(([e]) => !process.argv[2] || e === process.argv[2])) for (const perfil of ["asesor", "admin", "dueno"]) {
  const donde = `${equipo}/${perfil}`, page = await browser.newPage({ viewport });
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => falla(`${donde}: ${e.message}`));
  page.on("request", (r) => /^https?:/.test(r.url()) && falla(`${donde}: pide internet ${r.url()}`));
  await page.goto(url);
  await page.evaluate((p) => { const s = document.querySelector("#perfil"); s.value = p; s.dispatchEvent(new Event("change")); }, perfil);
  const titulos = [];
  const responde = (sel, bien) => page.evaluate(([s, b, datos]) => {
    const fuera = [];
    for (const q of document.querySelectorAll(s)) {
      const titulo = q.querySelector("h3").textContent.replace(/^\d+\. /, ""), d = datos.find(([t]) => t === titulo);
      if (!d) continue;
      const ops = [...q.querySelectorAll(".opcion")];
      ops[b ? d[2] : (d[2] + 1) % ops.length].click();
      const aviso = q.querySelector(".aviso").textContent;
      if (!(b ? aviso.startsWith("Correcto") : aviso.includes(d[1][d[2]]))) fuera.push(titulo);
      fuera.n = (fuera.n ?? 0) + 1;
    }
    return { fuera, n: fuera.n ?? 0 };
  }, [sel, bien, [...FINAL, ...MODULOS.flatMap((m) => m.preguntas)]]);
  for (let i = 0; i < 60; i++) {
    const t = await page.locator("main h1").innerText();
    titulos.push(t); vistas += 1;
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (ancho > 0) falla(`${donde}: «${t}» se sale ${ancho}px`);
    const rotas = await page.evaluate(async () => { await Promise.all([...document.images].map((m) => m.decode().catch(() => {}))); return [...document.images].filter((m) => !m.naturalWidth).length; });
    if (rotas) falla(`${donde}: «${t}» tiene ${rotas} imágenes rotas`);
    const m = MODULOS.find((x) => x.nombre === t);
    if (m) {
      const partes = await page.locator("section.bloque > h2").allInnerTexts();
      if (partes.length !== 10) falla(`${donde}: ${t} tiene ${partes.length} partes`);
      let r = await responde(".pregunta", false); r.fuera.forEach((q) => falla(`${donde}: ${q}`));
      await page.getByRole("button", { name: "Intentar otra vez" }).click();
      r = await responde(".pregunta", true); r.fuera.forEach((q) => falla(`${donde}: ${q}`)); preguntas += r.n;
      if (r.n !== m.preguntas.length) falla(`${donde}: ${t} respondió ${r.n}`);
      if (!(await page.locator("main").innerText()).includes("Módulo comprobado")) falla(`${donde}: ${t} no quedó comprobado`);
    }
    if (t === "Procesos completos") for (const [titulo, pasos] of ORDENAR.slice(0, perfil === "asesor" ? 2 : 3)) {
      const c = page.locator(".pregunta", { hasText: titulo });
      await c.getByRole("button", { name: pasos[1] }).click();
      if (!(await c.innerText()).includes("Todavía no")) falla(`${donde}: orden sin aviso`);
      for (const x of pasos) await c.getByRole("button", { name: x }).click();
      if (!(await c.innerText()).includes("ese es el orden")) falla(`${donde}: ${titulo}`);
    }
    if (t === "Práctica en pantalla") {
      const n = await page.locator(".tocar").count();
      for (let k = 0; k < n; k++) {
        const c = page.locator(".pregunta").nth(k), consigna = (await c.locator("h3").innerText()).replace(/^\d+\. /, ""), s = SIMULACIONES.find((x) => x[1] === consigna);
        const ok = await c.locator(".tocar").evaluate((el, [id, marca]) => { const z = MARCAS[id][marca - 1], r = el.getBoundingClientRect(); const toca = (x, y) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + x * r.width, clientY: r.top + y * r.height })); const av = () => el.closest(".pregunta").querySelector("[role=status]").textContent; toca(0.99, 0.985); const mal = av(); toca(z[0] + z[2] / 2, z[1] + z[3] / 2); return !mal.startsWith("Correcto") && av().startsWith("Correcto"); }, [s[0], s[2]]);
        if (!ok) falla(`${donde}: práctica «${consigna}»`);
      }
      await page.getByRole("button", { name: "Terminé la práctica" }).click();
    }
    if (t === "Evaluación final") {
      const r = await responde(".pregunta", true); r.fuera.forEach((q) => falla(`${donde}: ${q}`)); preguntas += r.n;
      if (!(await page.locator("main").innerText()).includes("Aprobaste")) falla(`${donde}: evaluación`);
    }
    const sig = page.locator(".pie").getByRole("button", { name: "Siguiente" });
    if (!(await sig.count())) break;
    await sig.click();
  }
  const esperados = MODULOS.filter((m) => perfil !== "asesor" || m.acceso === "todos").map((m) => m.nombre).filter((n) => !titulos.includes(n));
  if (esperados.length) falla(`${donde}: faltaron ${esperados}`);
  if (titulos.at(-1) !== "Ayuda") falla(`${donde}: terminó en ${titulos.at(-1)}`);
  if (await page.locator("#avance").innerText() !== "100%") falla(`${donde}: avance ${await page.locator("#avance").innerText()}`);
  await page.locator(".pie").getByRole("button", { name: "Anterior" }).click();
  await page.getByLabel("Buscar una palabra").fill("credito");
  if (await page.locator("main dl div").count() < 1) falla(`${donde}: glosario`);
  if (equipo === "celular") await page.getByRole("button", { name: "Abrir el índice" }).click();
  await page.locator("#nav").getByRole("button", { name: "Pipeline" }).click();
  await page.locator(".marco").first().click();
  if (!(await page.locator("dialog").isVisible())) falla(`${donde}: ampliar`);
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.reload();
  if (await page.locator("#avance").innerText() !== "100%") falla(`${donde}: no guardó el avance`);
  await page.close();
}
await browser.close();
console.log(`${vistas} pantallas y ${preguntas} preguntas revisadas. ${fallas.length ? `Fallas:\n${fallas.join("\n")}` : "Sin fallas."}`);
process.exit(fallas.length ? 1 : 0);
