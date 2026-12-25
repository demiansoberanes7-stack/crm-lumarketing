/** Presentación editable para dar el curso en persona. Uso: NODE_PATH=<módulos globales> node construir-ppt.mjs <ruta de apply_theme.js> */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ATENCION, BIENVENIDA, CURSO, FINAL, IA, INDICADORES, LIMITACIONES, OCULTOS, PERFILES, PRIMEROS, PROCESOS, REGLAS, TRABAJO } from "./contenido.mjs";
import { MODULOS } from "./modulos.mjs";
import { SHOTS } from "./pantallas.mjs";
const require = createRequire(import.meta.url);
const pptx = require("pptxgenjs"), sharp = require("sharp"), { applyTheme } = require(process.argv[2]);
const aqui = dirname(fileURLToPath(import.meta.url)), raiz = join(aqui, "..");
const ICONOS = JSON.parse(readFileSync(join(aqui, "recursos/iconos.json"), "utf8"));
const THEME = { name: "ARVEO", headFontFace: "Arial", bodyFontFace: "Calibri", colors: { dk1: "17171A", lt1: "FFFFFF", dk2: "4A494E", lt2: "F3F1EC", accent1: "B8963E", accent2: "C8102E", accent3: "1C6B43", accent4: "775C17", accent5: "F7EFDC", accent6: "8C8A84", hlink: "775C17", folHlink: "4A494E" } };
const pres = new pptx();
pres.layout = "LAYOUT_WIDE"; pres.title = CURSO.titulo; pres.author = "ARVEO"; pres.lang = "es-MX";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;
const num = { x: 12.2, y: 7.0, w: 0.6, h: 0.3, fontSize: 11, color: C.text2, align: "right" };
const logo = join(aqui, "recursos/logo.png");
const ph = (name, type, x, y, w, h, o) => ({ placeholder: { options: { name, type, x, y, w, h, margin: 0, ...o }, text: "" } });
pres.defineSlideMaster({ title: "Portada", background: { color: C.text1 }, objects: [ph("title", "title", 0.8, 2.5, 8.6, 1.7, { fontSize: 46, bold: true, color: C.background1, valign: "bottom", align: "left" }), ph("sub", "body", 0.8, 4.4, 8.6, 1.4, { fontSize: 20, color: C.accent5, valign: "top" })] });
pres.defineSlideMaster({ title: "Seccion", background: { color: C.accent5 }, objects: [ph("title", "title", 0.8, 2.5, 9, 1.4, { fontSize: 44, bold: true, color: C.text1, valign: "bottom", align: "left" }), ph("sub", "body", 0.8, 4.1, 9.5, 1.4, { fontSize: 20, color: C.text2, valign: "top" })], slideNumber: num });
pres.defineSlideMaster({ title: "Contenido", background: { color: C.background1 }, objects: [ph("title", "title", 0.6, 0.4, 11.4, 0.8, { fontSize: 32, bold: true, color: C.text1, valign: "middle", align: "left" }), { image: { path: logo, x: 0.6, y: 6.96, w: 1.25, h: 0.284 } }], slideNumber: num });
let sec = "";
const seccion = (t) => { sec = t; pres.addSection({ title: t }); };
const lamina = (master, titulo, notas) => { const s = pres.addSlide({ masterName: master, sectionTitle: sec }); s.addText(titulo, { placeholder: "title" }); if (notas) s.addNotes(notas); return s; };
const txt = (s, t, x, y, w, h, o = {}) => s.addText(t, { isTextBox: true, x, y, w, h, margin: 0, fontSize: 16, color: C.text1, valign: "top", ...o });
const caja = (s, x, y, w, h, color = C.background2, n = "Tarjeta") => s.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.1, fill: { color }, line: { color, width: 0 }, objectName: n });
async function icono(s, nombre, x, y, d, color = "775C17", fondo = C.accent5) {
  s.addShape(pres.ShapeType.ellipse, { x, y, w: d, h: d, fill: { color: fondo }, line: { color: fondo, width: 0 }, objectName: "Círculo" });
  const png = await sharp(Buffer.from(ICONOS[nombre].replaceAll("currentColor", `#${color}`)), { density: 800 }).resize(256).png().toBuffer(), k = d * 0.54;
  s.addImage({ data: `image/png;base64,${png.toString("base64")}`, x: x + (d - k) / 2, y: y + (d - k) / 2, w: k, h: k, altText: nombre, objectName: "Icono" });
}
const lista = (xs, o = {}) => xs.map((x, i) => ({ text: x, options: { bullet: o.num ? { type: "number" } : { indent: 14 }, breakLine: i < xs.length - 1, paraSpaceAfter: 7 } }));
async function foto(s, id, x, y, w, h) {
  const f = join(raiz, "capturas", `${id}.jpg`), m = await sharp(f).metadata(), k = Math.min(w / m.width, h / m.height), W = m.width * k, H = m.height * k;
  s.addImage({ path: f, x: x + (w - W) / 2, y, w: W, h: H, altText: `Pantalla real: ${SHOTS[id].title}`, objectName: `Captura ${id}` });
  s.addShape(pres.ShapeType.rect, { x: x + (w - W) / 2, y, w: W, h: H, fill: { color: C.background1, transparency: 100 }, line: { color: C.accent6, width: 0.75 }, objectName: "Marco" });
}
async function pantalla(titulo, id, notas) {
  const s = lamina("Contenido", titulo, notas);
  await foto(s, id, 0.6, 1.4, 8.4, 5.35);
  const marcas = SHOTS[id].marks, paso = Math.min(1.0, 5.3 / marcas.length);
  marcas.forEach(([, t], i) => {
    const y = 1.45 + i * paso;
    s.addText(String(i + 1), { isTextBox: true, shape: pres.ShapeType.ellipse, x: 9.35, y, w: 0.36, h: 0.36, margin: 0, align: "center", valign: "middle", fontSize: 13, bold: true, color: C.background1, fill: { color: C.accent2 }, objectName: `Número ${i + 1}` });
    txt(s, t, 9.85, y + 0.03, 2.95, paso - 0.08, { fontSize: 15 });
  });
}
const titulo = (m, t) => (t.toLowerCase().includes(m.nombre.toLowerCase()) ? t : `${m.nombre}: ${t[0].toLowerCase()}${t.slice(1)}`);
const LETRA = ["A", "B", "C", "D"];
function quiz(s, [q, ops], x, y, w) {
  txt(s, q, x, y, w, 1.05, { fontSize: 18, bold: true, valign: "middle" });
  ops.forEach((o, i) => {
    const Y = y + 1.2 + i * 0.95;
    caja(s, x, Y, w, 0.82, C.background1, `Opción ${LETRA[i]}`);
    s.addText(LETRA[i], { isTextBox: true, shape: pres.ShapeType.ellipse, x: x + 0.16, y: Y + 0.2, w: 0.42, h: 0.42, margin: 0, align: "center", valign: "middle", fontSize: 14, bold: true, color: C.accent4, fill: { color: C.accent5 } });
    txt(s, o, x + 0.75, Y, w - 0.9, 0.82, { fontSize: 15, valign: "middle" });
  });
}
const respuesta = ([, ops, ok, x]) => `Respuesta: ${LETRA[ok]}. ${ops[ok]}. ${x}`;
function columnas(titulo, cab, filas, anchos, notas, alto) {
  const s = lamina("Contenido", titulo, notas);
  s.addTable([cab.map((t) => ({ text: t, options: { bold: true, color: C.background1, fill: { color: C.text1 } } })), ...filas.map((f, i) => f.map((t, j) => ({ text: t, options: { bold: j === 0, color: C.text1, fill: { color: i % 2 ? C.background1 : C.background2 } } })))], { x: 0.6, y: 1.45, w: 12.13, colW: anchos, fontSize: 14, margin: [0.07, 0.12, 0.07, 0.12], valign: "middle", border: { type: "none" }, rowH: alto, objectName: titulo });
}

/* Bienvenida */
seccion("Bienvenida");
{
  const s = lamina("Portada", CURSO.titulo, "Preséntate y pregunta a cada persona qué hace y qué usa hoy para anotar clientes.\nAclara que todos los datos de las pantallas son inventados.");
  s.addText(CURSO.subtitulo, { placeholder: "sub" });
  s.addShape(pres.ShapeType.roundRect, { x: 9.6, y: 2.75, w: 3.1, h: 1.35, rectRadius: 0.12, fill: { color: C.background1 }, line: { color: C.background1, width: 0 }, objectName: "Fondo del logo" });
  s.addImage({ path: logo, x: 9.85, y: 3.12, w: 2.6, h: 0.59, altText: "ARVEO", objectName: "Logo" });
}
{
  const s = lamina("Contenido", "Qué es ARVEO CRM y qué ganas", `${BIENVENIDA.que}\n${BIENVENIDA.paraque}\nPregunta: ¿qué se nos ha perdido por no tenerlo anotado?`);
  txt(s, BIENVENIDA.que, 0.6, 1.4, 12.1, 0.9, { fontSize: 18 });
  const ic = ["BookOpen", "ListChecks", "MessagesSquare", "ChartPie"];
  for (const [i, [t, p]] of BIENVENIDA.beneficios.entries()) { const x = 0.6 + (i % 2) * 6.2, y = 2.6 + Math.floor(i / 2) * 2.1; caja(s, x, y, 5.95, 1.85); await icono(s, ic[i], x + 0.3, y + 0.45, 0.95, "775C17"); txt(s, t, x + 1.55, y + 0.35, 4.1, 0.4, { fontSize: 20, bold: true }); txt(s, p, x + 1.55, y + 0.8, 4.1, 0.9); }
}
{
  const s = lamina("Contenido", "Cómo se conecta todo", "Sigue el camino con una persona inventada, por ejemplo Laura Muestra.\nPregunta en cada paso: ¿quién lo hace en nuestra empresa?");
  BIENVENIDA.relacion.forEach((t, i) => { const f = Math.floor(i / 3), x = 0.6 + (i % 3) * 4.1, y = 1.6 + f * 1.75; caja(s, x, y, 3.6, 1.3); s.addText(String(i + 1), { isTextBox: true, shape: pres.ShapeType.ellipse, x: x + 0.2, y: y + 0.4, w: 0.5, h: 0.5, margin: 0, align: "center", valign: "middle", bold: true, fontSize: 16, color: C.background1, fill: { color: C.accent1 } }); txt(s, t, x + 0.9, y, 2.55, 1.3, { fontSize: 17, valign: "middle" }); if (i % 3 < 2) txt(s, "→", x + 3.62, y, 0.46, 1.3, { fontSize: 22, bold: true, align: "center", valign: "middle", color: C.accent4 }); });
}
{
  const s = lamina("Contenido", "Reglas de oro", "Léelas en voz alta y pide un ejemplo de cada una.");
  for (const [i, t] of REGLAS.entries()) { const x = 0.6 + (i % 2) * 6.2, y = 1.55 + Math.floor(i / 2) * 1.7; caja(s, x, y, 5.95, 1.4); await icono(s, "Check", x + 0.3, y + 0.35, 0.7); txt(s, t, x + 1.25, y, 4.5, 1.4, { fontSize: 18, valign: "middle" }); }
}
columnas("Cada perfil ve lo que necesita", ["Perfil", "En el sistema", "Qué ve", "No le corresponde"], PERFILES.map((p) => [p.nombre, p.sistema, p.ve, p.nohace.slice(0, 2).join(" ")]), [1.7, 1.7, 4.2, 4.53], "Pregunta a cada persona cuál es su perfil. Aclara que «Miembro» es el asesor.\nSi alguien ve «no disponible para tu rol», no es una falla.", 0.8);

seccion("Primeros pasos");
lamina("Seccion", "Primeros pasos", "Cada persona debe tener un equipo con la copia de práctica abierta.").addText("Entrar, moverse, buscar y salir", { placeholder: "sub" });
for (const p of PRIMEROS.filter((x) => x.pantalla !== "bandeja")) await pantalla(p.t, p.pantalla, `Demuestra y pide que lo repitan:\n${p.s.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n\nAclara: ${p.nota}`);

for (const g of [...new Set(MODULOS.map((m) => m.grupo))]) {
  const ms = MODULOS.filter((m) => m.grupo === g);
  seccion(`Módulos: ${g}`);
  lamina("Seccion", g, "Presenta los módulos de esta sección y pregunta quién ya los ha usado.").addText(ms.map((m) => m.nombre).join(" · "), { placeholder: "sub" });
  for (const m of ms) {
    for (const [i, id] of m.pantallas.entries()) await pantalla(i ? titulo(m, SHOTS[id].title) : m.nombre, id, i ? "Recorre los números en orden. Pide a alguien que explique uno." : `Para qué sirve: ${m.para}\nCuándo se usa: ${m.cuando.join(" ")}\nCómo se entra: ${m.ingreso.join(" ")}\nQuién lo usa: ${m.acceso === "admin" ? "administración y dirección" : "todos los perfiles"}.`);
    {
      const s = lamina("Contenido", `${m.nombre}: hazlo tú`, `Demuestra primero.\n${m.pasos.map((p) => `${p.t}:\n${p.s.map((x, i) => `${i + 1}. ${x}`).join("\n")}`).join("\n\n")}\n\nReto: ${m.reto}\nDespués: ${m.despues.join(" ")}`);
      const p = m.pasos[0];
      txt(s, p.t, 0.6, 1.5, 5.9, 0.45, { fontSize: 20, bold: true });
      txt(s, lista(p.s, { num: true }), 0.6, 2.05, 5.9, 4.6);
      caja(s, 6.9, 1.45, 5.83, 5.3, C.accent5, "Ejercicio");
      await icono(s, "MousePointerClick", 7.15, 1.65, 0.6, "775C17", C.background1);
      txt(s, "Ejercicio", 7.9, 1.65, 4.6, 0.6, { fontSize: 20, bold: true, valign: "middle" });
      txt(s, m.ejercicio.situacion, 7.15, 2.42, 5.35, 1.1);
      txt(s, lista(m.ejercicio.pasos, { num: true }), 7.15, 3.55, 5.35, 2.15);
      txt(s, [{ text: "Quedó bien si: ", options: { bold: true } }, { text: m.ejercicio.esperado }], 7.15, 5.75, 5.35, 0.9, { fontSize: 14 });
    }
    {
      const s = lamina("Contenido", `${m.nombre}: evita errores y comprueba`, `${respuesta(m.preguntas[0])}\n\nOtras preguntas:\n${m.preguntas.slice(1).map((q) => `${q[0]} ${respuesta(q)}`).join("\n")}${m.limite ? `\n\nTen en cuenta: ${m.limite}` : ""}\nBuenas prácticas: ${m.practicas.join(" ")}`);
      let y = 1.5;
      for (const [e, sol] of m.errores) { txt(s, e, 0.6, y, 5.9, 0.6, { bold: true, valign: "bottom" }); txt(s, sol, 0.6, y + 0.65, 5.9, 1.0, { fontSize: 15, color: C.text2 }); y += 1.75; }
      caja(s, 6.9, 1.45, 5.83, 5.3, C.background2, "Pregunta");
      quiz(s, m.preguntas[0], 7.2, 1.65, 5.23);
    }
  }
}
seccion("Procesos completos");
lamina("Seccion", "Procesos completos", "Forma equipos. Cada equipo resuelve un proceso en la copia de práctica y lo explica.").addText("Varios módulos trabajando juntos", { placeholder: "sub" });
for (const p of PROCESOS) {
  const s = lamina("Contenido", p.t, `Situación: ${p.situacion}\nDatos que se registran: ${p.datos}\nPide a un equipo que lo haga completo.`);
  txt(s, p.situacion, 0.6, 1.3, 12.1, 0.5, { fontSize: 18, color: C.text2 });
  const n = p.pasos.length, w = (12.13 - (n - 1) * 0.25) / n;
  for (const [i, [id, t]] of p.pasos.entries()) { const m = MODULOS.find((x) => x.id === id), x = 0.6 + i * (w + 0.25); caja(s, x, 2.1, w, 3.5); await icono(s, m.icono, x + 0.2, 2.3, 0.62); txt(s, m.nombre, x + 0.2, 3.05, w - 0.3, 0.4, { fontSize: n > 5 ? 14 : 17, bold: true }); txt(s, t, x + 0.2, 3.5, w - 0.35, 2.0, { fontSize: 14 }); if (i < n - 1) txt(s, "›", x + w, 3.45, 0.25, 0.5, { fontSize: 24, bold: true, align: "center", valign: "middle", color: C.accent4 }); }
  txt(s, [{ text: "Quedó bien si: ", options: { bold: true } }, { text: p.comprobar }], 0.6, 5.9, 12.1, 0.8);
}
seccion("Atención, agenda e IA");
lamina("Seccion", "Trabajo de todos los días", "Une lo aprendido con la rutina real de cada perfil.").addText("Atención a clientes, agenda, inteligencia artificial y reportes", { placeholder: "sub" });
{
  const s = lamina("Contenido", "Atender bien, todos los días", `Rutina:\n${ATENCION.rutina.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n\n${ATENCION.asesor}`);
  txt(s, "La rutina", 0.6, 1.5, 5.9, 0.45, { fontSize: 20, bold: true }); txt(s, lista(ATENCION.rutina, { num: true }), 0.6, 2.05, 5.7, 4.5);
  ATENCION.formula.forEach(([t, p], i) => { const x = 6.9 + (i % 2) * 2.99, y = 1.5 + Math.floor(i / 2) * 2.55; caja(s, x, y, 2.84, 2.35, C.accent5); txt(s, t, x + 0.25, y + 0.3, 2.4, 0.45, { fontSize: 20, bold: true }); txt(s, p, x + 0.25, y + 0.9, 2.4, 1.3); });
}
for (const [i, c] of ATENCION.casos.entries()) { const s = lamina("Contenido", `Practica una respuesta (${i + 1} de ${ATENCION.casos.length})`, `Pide que primero escriban su propia respuesta.\nLa mejor es ${LETRA[c.a]}. ${c.x}`); caja(s, 0.6, 1.6, 4.9, 2.6, C.accent5, "Mensaje"); await icono(s, "MessagesSquare", 0.85, 1.85, 0.6, "775C17", C.background1); txt(s, "El cliente escribe", 1.65, 1.85, 3.6, 0.6, { valign: "middle", color: C.text2 }); txt(s, `«${c.m}»`, 0.85, 2.65, 4.4, 1.4, { fontSize: 20, bold: true }); c.o.forEach((o, k) => { const y = 1.6 + k * 1.65; caja(s, 5.9, y, 6.83, 1.45); txt(s, LETRA[k], 6.15, y, 0.4, 1.45, { fontSize: 22, bold: true, color: C.accent4, valign: "middle" }); txt(s, o, 6.7, y, 5.8, 1.45, { valign: "middle" }); }); }
columnas("¿Calendario, tarea o proyecto?", ["Si…", "Usa"], TRABAJO.elegir, [8.5, 3.63], `Cómo se conectan:\n${TRABAJO.conexion.map(([a, b]) => `${a}: ${b}`).join("\n")}`, 0.75);
columnas("La inteligencia artificial en ARVEO CRM", ["Herramienta", "Para qué", "Cuándo", "Quién"], IA.herramientas, [2.1, 4.1, 3.5, 2.43], IA.intro, 0.8);
columnas("Pide con claridad", ["En lugar de", "Escribe", "Por qué"], IA.ejemplos, [2.7, 5.2, 4.23], "Markitos actúa al pulsar Enter. No pide confirmación. Para una nota, separa el texto con dos puntos: «Agrega nota a Laura Muestra: …».", 0.8);
{
  const s = lamina("Contenido", "Antes de confiar en la IA", `Límites: ${IA.limites.join(" ")}`);
  for (const [i, [t, xs, ic]] of [["Consulta antes de enviar", IA.autoriza, "TriangleAlert"], ["Revisa la respuesta", IA.revision, "ClipboardCheck"]].entries()) { const x = 0.6 + i * 6.2; caja(s, x, 1.5, 5.95, 5.1); await icono(s, ic, x + 0.3, 1.75, 0.65); txt(s, t, x + 1.15, 1.75, 4.6, 0.65, { fontSize: 20, bold: true, valign: "middle" }); txt(s, lista(xs), x + 0.3, 2.75, 5.35, 3.7, { fontSize: 17 }); }
}
for (const k of [0, 5]) columnas(k ? "Leer los indicadores: seguimiento" : "Leer los indicadores: lo primero", ["Indicador", "Qué muestra", "Si sube", "Si baja", "Qué hacer"], INDICADORES.slice(k, k + 5), [2.0, 3.0, 2.2, 2.33, 2.6], "Abre el Dashboard de práctica, señala cada número y pregunta: ¿qué harían hoy con este dato?", 0.85);

seccion("Evaluación y cierre");
lamina("Seccion", "Comprueba lo aprendido", `La evaluación completa tiene ${FINAL.length} preguntas y está en la carpeta de evaluaciones y en la presentación interactiva. Se aprueba con 80%.`).addText("Casos para resolver en grupo", { placeholder: "sub" });
for (const q of FINAL.filter((x) => x[4] === "Casos prácticos").slice(0, 4)) { const s = lamina("Contenido", "Caso práctico", respuesta(q)); caja(s, 0.6, 1.5, 12.13, 5.1); quiz(s, [q[0].replace(/^Caso: ./, (x) => x.at(-1).toUpperCase()), ...q.slice(1)], 1.0, 1.75, 11.33); }
{
  const s = lamina("Portada", "Empieza hoy", `Pide a cada persona un compromiso: qué va a registrar mañana.\n\nMódulos ocultos hoy: ${OCULTOS.map(([n]) => n).join(", ")}.\nSobre este material: ${LIMITACIONES.join(" ")}`);
  s.addText("Registra a tu próximo prospecto, agenda su visita y deja una tarea con fecha.", { placeholder: "sub" });
}
const salida = join(raiz, "presentacion-powerpoint/Capacitacion-ARVEO-CRM.pptx");
await pres.writeFile({ fileName: salida });
await applyTheme(salida, THEME);
console.log("PowerPoint listo");
