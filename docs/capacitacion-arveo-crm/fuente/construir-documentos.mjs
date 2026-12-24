/** Manual, guía del instructor, evaluación e inventario en Word y PDF. Uso: NODE_PATH=<módulos> node construir-documentos.mjs <ruta de soffice.py> */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ATENCION, AYUDA, BIENVENIDA, CURSO, ESTADOS, FINAL, GLOSARIO, IA, INDICADORES, LIMITACIONES, OCULTOS, PERFILES, PRIMEROS, PROCESOS, REGLAS, TRABAJO } from "./contenido.mjs";
import { MODULOS } from "./modulos.mjs";
import { SHOTS } from "./pantallas.mjs";
const require = createRequire(import.meta.url);
const D = require("docx"), sharp = require("sharp"), JSZip = require("jszip");
const { AlignmentType, Bookmark, BorderStyle, Document, Footer, HeadingLevel, ImageRun, LevelFormat, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableOfContents, TableRow, TextRun, VerticalAlign, WidthType } = D;
const aqui = dirname(fileURLToPath(import.meta.url)), raiz = join(aqui, "..");
const ANCHO = 10080, LETRA = ["A", "B", "C", "D"];
const corre = (t, o = {}) => (Array.isArray(t) ? t : [t]).map((x) => (typeof x === "string" ? new TextRun({ text: x, ...o }) : x));
const b = (t) => new TextRun({ text: t, bold: true });
const p = (t, o = {}) => new Paragraph({ children: corre(t), spacing: { after: 120 }, ...o });
// Los títulos del documento que se está armando: con ellos se escribe el índice.
let indice = [];
const h = (n, t, o = {}) => { const href = `t${indice.length + 1}`; indice.push({ title: t, level: n, href }); return new Paragraph({ heading: HeadingLevel[`HEADING_${n}`], children: [new Bookmark({ id: href, children: [new TextRun(t)] })], ...o }); };
const vin = (xs) => xs.map((t) => new Paragraph({ children: corre(t), numbering: { reference: "vineta", level: 0 }, spacing: { after: 60 } }));
let serie = 0;
const nums = (xs) => { const instance = ++serie; return xs.map((t) => new Paragraph({ children: corre(t), numbering: { reference: "numeros", level: 0, instance }, spacing: { after: 60 } })); };
const sin = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, raya = { style: BorderStyle.SINGLE, size: 4, color: "DFDDD7" };
const celda = (kids, w, o = {}) => new TableCell({ children: (Array.isArray(kids) ? kids : [kids]).map((k) => (typeof k === "string" ? new Paragraph({ children: [new TextRun({ text: k, bold: o.bold, color: o.color, size: 20 })] }) : k)), width: { size: w, type: WidthType.DXA }, margins: { top: 80, bottom: 80, left: 110, right: 110 }, verticalAlign: VerticalAlign.TOP, shading: o.fondo && { type: ShadingType.CLEAR, color: "auto", fill: o.fondo } });
function tabla(cab, filas, anchos) {
  return [new Table({ columnWidths: anchos, width: { size: anchos.reduce((a, x) => a + x), type: WidthType.DXA }, borders: { top: raya, bottom: raya, left: sin, right: sin, insideHorizontal: raya, insideVertical: sin },
    rows: [new TableRow({ tableHeader: true, cantSplit: true, children: cab.map((t, i) => celda(t, anchos[i], { bold: true, color: "FFFFFF", fondo: "17171A" })) }), ...filas.map((f) => new TableRow({ cantSplit: true, children: f.map((t, i) => celda(t, anchos[i], { bold: i === 0 })) }))] }), p("", { spacing: { after: 60 } })];
}
const recuadro = (kids, fondo = "F7EFDC") => [new Table({ columnWidths: [ANCHO], width: { size: ANCHO, type: WidthType.DXA }, borders: { top: sin, bottom: sin, left: sin, right: sin, insideHorizontal: sin, insideVertical: sin }, rows: [new TableRow({ cantSplit: true, children: [celda(kids.map((k) => (typeof k === "string" || Array.isArray(k) ? p(k, { spacing: { after: 60 } }) : k)), ANCHO, { fondo })] })] }), p("", { spacing: { after: 60 } })];
const imagenes = {};
for (const id of Object.keys(SHOTS)) { const buf = await sharp(join(raiz, "capturas", `${id}.jpg`)).resize({ width: 1500, withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true }).toBuffer({ resolveWithObject: true }); imagenes[id] = buf; }
function captura(id) {
  const { data, info } = imagenes[id], s = SHOTS[id], k = Math.min(640 / info.width, (s.mobile ? 400 : 430) / info.height);
  return [new Paragraph({ children: [b(s.title)], keepNext: true, spacing: { before: 120, after: 80 } }),
    new Paragraph({ keepNext: true, alignment: AlignmentType.CENTER, spacing: { after: 100 }, border: undefined, children: [new ImageRun({ type: "jpg", data, transformation: { width: Math.round(info.width * k), height: Math.round(info.height * k) }, altText: { title: s.title, description: `Pantalla real: ${s.title}`, name: id } })] }),
    ...s.marks.map(([, t], i) => new Paragraph({ children: [new TextRun({ text: `${i + 1}  `, bold: true, color: "C8102E" }), new TextRun(t)], spacing: { after: 40 }, indent: { left: 360, hanging: 360 }, keepNext: i < s.marks.length - 1 })), p("", { spacing: { after: 40 } })];
}
/** Página de cada título, leída del PDF ya armado. */
function paginas(pdf, entradas) {
  const hojas = execFileSync("pdftotext", ["-layout", pdf, "-"], { maxBuffer: 1e8 }).toString().split("\f").map((x) => x.split("\n").map((l) => l.trim().replace(/\s+/g, " ")));
  let desde = hojas.findIndex((x) => x.includes("Contenido")) + 1;
  // El índice puede ocupar más de una hoja; sus renglones terminan en número y no coinciden con el título solo.
  return entradas.map((e) => { let k = desde; while (k < hojas.length && !hojas[k].some((l) => l && (l === e.title || (l.length > 25 && e.title.startsWith(l))))) k += 1; if (k === hojas.length) throw new Error(`Sin página: ${e.title}`); desde = k; return { ...e, page: k + 1 }; });
}
async function guarda(ruta, titulo, sub, cuerpo, niveles = 2) {
  const entradas = indice.filter((t) => t.level <= niveles);
  indice = [];
  const pdf = join(raiz, ruta).replace(/docx$/, "pdf");
  // Dos vueltas: la primera da los números de página del índice.
  for (const toc of [() => entradas.map((e) => ({ ...e, page: 88 })), () => paginas(pdf, entradas)]) {
    await escribe(ruta, titulo, sub, cuerpo, niveles, toc());
    execFileSync("python3", [process.argv[2], "--headless", "--convert-to", "pdf", "--outdir", dirname(pdf), join(raiz, ruta)], { stdio: "ignore" });
  }
  console.log(ruta);
}
async function escribe(ruta, titulo, sub, cuerpo, niveles, cachedEntries) {
  const logo = readFileSync(join(aqui, "recursos/logo.png")), F = "Arial";
  const est = (size, before, after, color = "17171A") => ({ run: { font: F, size, bold: true, color }, paragraph: { spacing: { before, after }, keepNext: true } });
  const doc = new Document({ creator: "ARVEO", title: titulo, features: { updateFields: false },
    styles: { default: { document: { run: { font: "Calibri", size: 22, color: "17171A" }, paragraph: { spacing: { line: 276, lineRule: "auto" } } }, title: est(56, 0, 160), heading1: est(34, 360, 140), heading2: est(26, 280, 100, "775C17"), heading3: est(22, 200, 60) } },
    numbering: { config: [{ reference: "vineta", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 440, hanging: 260 } } } }] }, { reference: "numeros", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 440, hanging: 380 } } } }] }] },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 } }, titlePage: true },
      footers: { first: new Footer({ children: [p("")] }), default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `${titulo} · `, size: 18, color: "5D5C61" }), new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "5D5C61" })] })] }) },
      children: [new Paragraph({ spacing: { before: 2600, after: 500 }, children: [new ImageRun({ type: "png", data: logo, transformation: { width: 300, height: 68 }, altText: { title: "ARVEO", description: "Logo de ARVEO", name: "logo" } })] }),
        new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(titulo)] }), new Paragraph({ children: [new TextRun({ text: sub, size: 28, color: "5D5C61" })], spacing: { after: 300 } }), p("Diciembre de 2026"), p(CURSO.aviso),
        new Paragraph({ pageBreakBefore: true, spacing: { after: 200 }, children: [new TextRun({ text: "Contenido", bold: true, size: 34, font: F })] }), new TableOfContents("Contenido", { hyperlink: true, headingStyleRange: `1-${niveles}`, cachedEntries }), ...cuerpo.flat(9).filter(Boolean)] }] });
  const zip = await JSZip.loadAsync(await Packer.toBuffer(doc)), limpio = new JSZip();
  // Sin las entradas de carpeta: algunos visores en línea rechazan el archivo si las trae.
  for (const f of Object.values(zip.files)) if (!f.dir) limpio.file(f.name, await f.async("nodebuffer"), { createFolders: false });
  writeFileSync(join(raiz, ruta), await limpio.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}
const h1 = (t) => h(1, t, { pageBreakBefore: true });
const mod = (id) => MODULOS.find((m) => m.id === id);
const quien = (m) => (m.acceso === "admin" ? "Administración y dirección" : "Todos los perfiles");
const opciones = (q) => q[1].map((o, i) => p([b(`${LETRA[i]}. `), o], { spacing: { after: 40 }, indent: { left: 360 } }));
const pregunta = (q, i) => [p([b(`${i + 1}. ${q[0]}`)], { keepNext: true, spacing: { before: 140, after: 60 } }), ...opciones(q)];
const clave = (qs) => tabla(["Pregunta", "Respuesta", "Por qué"], qs.map((q, i) => [String(i + 1), `${LETRA[q[2]]}. ${q[1][q[2]]}`, q[3]]), [1200, 3900, 4980]);
const titulos = ["¿Para qué sirve?", "¿Cuándo debo utilizarlo?", "¿Cómo ingreso?", "Conociendo la pantalla", "¿Cómo se utiliza?", "¿Qué sucede después?", "Errores frecuentes", "Buenas prácticas", "Ejercicio práctico", "Comprobación de aprendizaje"];
const seccionModulo = (m) => [h1(m.nombre), p([new TextRun({ text: m.lema, italics: true })]), p([b("Quién lo usa: "), quien(m), ". ", b("Estado: "), ESTADOS[m.estado], "."]),
  h(2, titulos[0]), p(m.para), h(2, titulos[1]), vin(m.cuando), h(2, titulos[2]), nums(m.ingreso), h(2, titulos[3]), m.pantallas.map(captura),
  h(2, titulos[4]), m.pasos.map((x) => [h(3, x.t), nums(x.s)]), h(2, titulos[5]), vin(m.despues), m.relacion.length > 0 && p([b("Se relaciona con: "), m.relacion.map((r) => mod(r).nombre).join(", "), "."]),
  h(2, titulos[6]), tabla(["Error", "Qué hacer"], m.errores, [4000, 6080]), h(2, titulos[7]), vin(m.practicas), m.limite && recuadro([[b("Ten en cuenta: "), m.limite]]),
  h(2, titulos[8]), recuadro([[b("Situación: "), m.ejercicio.situacion]]), nums(m.ejercicio.pasos), p([b("Quedó bien si: "), m.ejercicio.esperado]), p([b("Reto: "), m.reto]),
  h(2, titulos[9]), m.preguntas.map(pregunta), p([b("Respuestas: "), m.preguntas.map((q, i) => `${i + 1}${LETRA[q[2]]}`).join(", "), "."], { spacing: { before: 160 } })];

await guarda("manual-usuario/Manual-de-usuario-ARVEO-CRM.docx", "Manual de usuario de ARVEO CRM", "Guía paso a paso para todo el equipo", [
  h1("Bienvenida"), p(BIENVENIDA.que), p(BIENVENIDA.paraque), h(2, "Qué ganas al usarlo"), vin(BIENVENIDA.beneficios.map(([t, x]) => [b(`${t}. `), x])), h(2, "Cómo se conecta todo"), nums(BIENVENIDA.relacion), h(2, "Los módulos"), tabla(["Módulo", "Para qué", "Quién lo usa"], MODULOS.map((m) => [m.nombre, m.lema, quien(m)]), [2100, 5380, 2600]), h(2, "Reglas de oro"), vin(REGLAS),
  h1("Primeros pasos"), PRIMEROS.map((x) => [h(2, x.t), nums(x.s), captura(x.pantalla), recuadro([x.nota])]),
  MODULOS.map(seccionModulo),
  h1("Procesos completos"), PROCESOS.map((x) => [h(2, x.t), p([b("Situación: "), x.situacion]), p([b("Datos que registras: "), x.datos]), tabla(["Paso", "Módulo", "Qué haces"], x.pasos.map(([m, t], i) => [String(i + 1), mod(m).nombre, t]), [900, 2300, 6880]), p([b("Quedó bien si: "), x.comprobar])]),
  h1("Atención a clientes"), h(2, "La rutina"), nums(ATENCION.rutina), h(2, "Una buena respuesta"), vin(ATENCION.formula.map(([t, x]) => [b(`${t}. `), x])), recuadro([ATENCION.asesor]), h(2, "Ejemplos"), tabla(["El cliente escribe", "Buena respuesta", "Por qué"], ATENCION.casos.map((c) => [c.m, c.o[c.a], c.x]), [2900, 4300, 2880]),
  h1("Agenda, tareas y proyectos"), tabla(["Si…", "Usa"], TRABAJO.elegir, [7000, 3080]), h(2, "Cómo se conectan"), tabla(["Esto", "Hace esto"], TRABAJO.conexion, [3500, 6580]),
  h1("Inteligencia artificial"), p(IA.intro), tabla(["Herramienta", "Para qué", "Cuándo", "Quién"], IA.herramientas, [1900, 3300, 2700, 2180]), h(2, "Cómo pedir algo"), tabla(["En lugar de", "Escribe", "Por qué"], IA.ejemplos, [2300, 4300, 3480]), h(2, "Consulta a una persona responsable antes de enviar"), vin(IA.autoriza), h(2, "Cómo revisar una respuesta"), nums(IA.revision), h(2, "Límites"), vin(IA.limites),
  h1("Reportes e indicadores"), INDICADORES.map(([n, q, s, x, a]) => [h(2, n), p(q), p([b("Si sube: "), s, "  ", b("Si baja: "), x]), p([b("Qué hacer: "), a])]),
  h1("Guía por perfil"), PERFILES.map((x) => [h(2, `${x.nombre} (en el sistema: ${x.sistema})`), p(x.lema), p([b("Qué ve: "), x.ve]), p([b("Módulos: "), x.modulos === "todos" ? "todos los visibles." : `${x.modulos.map((m) => mod(m).nombre).join(", ")}.`]), h(3, "Puede"), vin(x.hace), h(3, "No le corresponde"), vin(x.nohace), h(3, "Un día normal"), nums(x.dia)]),
  h1("Ayuda"), AYUDA.map(([q, a]) => [h(3, q), p(a)]),
  h1("Glosario"), tabla(["Palabra", "Qué significa"], GLOSARIO, [2500, 7580]), h(2, "Sobre este manual"), vin(LIMITACIONES),
], 1);

const horas = [["Bienvenida y primeros pasos", "45 min", "Todos"], ["Prospectos, Pipeline y Clientes", "75 min", "Todos"], ["Calendario y Tareas", "45 min", "Todos"], ["Cotizador, Propiedades y Volantes", "75 min", "Todos"], ["Proyectos, Estrategias, Expedientes y Contratos", "75 min", "Todos"], ["Bandeja y Contabilidad", "75 min", "Administración"], ["Markitos, Alianzas, Laboratorio, Inteligencia y Ajustes", "75 min", "Administración"], ["Procesos completos y evaluación", "90 min", "Todos"]];
await guarda("guia-instructor/Guia-del-instructor-ARVEO-CRM.docx", "Guía del instructor", "Cómo dar la capacitación de ARVEO CRM", [
  h1("Antes de empezar"), vin(["Consigue una copia de práctica del sistema. No des el curso con clientes reales.", "Crea una cuenta de práctica por persona, con el perfil que usará en su trabajo.", "Abre la presentación de PowerPoint: en las notas de cada lámina está lo que debes decir y las respuestas.", "Pide a cada persona que abra la presentación interactiva en su equipo o celular.", "Prueba el proyector y el internet."]),
  recuadro([[b("Si no hay copia de práctica: "), "usa las pantallas del curso y los ejercicios de «Práctica en pantalla». No hagas ejercicios de borrar, aprobar o enviar en el sistema real."]]),
  h(2, "Plan sugerido"), p("Los tiempos son una propuesta para un grupo de hasta ocho personas. Ajústalos a tu equipo."), tabla(["Sesión", "Tiempo", "Quién asiste"], horas, [5600, 1800, 2680]),
  h(2, "Cómo dar cada módulo"), nums(["Explica para qué sirve con un caso de la empresa.", "Demuestra una vez, despacio, diciendo en voz alta dónde tocas.", "Cada persona lo repite en su equipo.", "Hagan el ejercicio. Camina y observa: no tomes el ratón.", "Haz la pregunta de comprobación y pide que expliquen por qué."]),
  h(2, "Quien termina antes"), p("Dale el reto del módulo o pídele que ayude a otra persona sin tocar su equipo."),
  h1("Primeros pasos"), PRIMEROS.map((x) => [h(3, x.t), p([b("Demuestra: "), x.s.join(" ")]), p([b("Aclara: "), x.nota])]),
  h1("Módulo por módulo"), MODULOS.map((m) => [h(2, m.nombre), p([b("Asisten: "), quien(m), "."]), p([b("Explica: "), m.para]), p([b("Demuestra: "), m.pasos.map((x) => x.t).join("; "), "."]), p([b("Insiste en estos errores: ")], { spacing: { after: 40 }, keepNext: true }), vin(m.errores.map(([e, s]) => `${e} ${s}`)), p([b("Ejercicio: "), m.ejercicio.situacion]), p([b("Lo lograron si: "), m.ejercicio.esperado]), p([b("Reto: "), m.reto]), p([b("Pregunta: "), m.preguntas[0][0], " ", b("Respuesta: "), `${m.preguntas[0][1][m.preguntas[0][2]]}. `, m.preguntas[0][3]]), m.limite && p([b("Aclara el límite: "), m.limite])]),
  h1("Procesos en equipo"), p("Forma equipos de dos o tres. Cada equipo resuelve un proceso y lo muestra a los demás en cinco minutos."), tabla(["Proceso", "Situación", "Lo lograron si"], PROCESOS.map((x) => [x.t, x.situacion, x.comprobar]), [2500, 3500, 4080]),
  h1("Comprobar que aprendieron"), tabla(["Qué observar", "Ya lo domina", "Necesita apoyo"], [["Encontrar un módulo", "Va directo", "Recorre el menú al azar"], ["Registrar a una persona", "Busca antes y usa el 52", "Duplica o deja datos vacíos"], ["Dar seguimiento", "Deja tarea o cita con fecha", "Solo escribe una nota"], ["Usar la IA", "Revisa lo que hizo", "Confía sin comprobar"], ["Pedir ayuda", "Pregunta antes de borrar o aprobar", "Prueba con datos reales"]], [2900, 3400, 3780]),
  p("La evaluación final se aprueba con 80%. Quien no la apruebe repasa los temas que falló y la repite."), h(2, "Una semana después"), vin(["Revisa en el Dashboard que cada persona esté registrando.", "Busca tarjetas sin mover y tareas vencidas, y resuélvanlas juntos.", "Pregunta qué parte sigue costando trabajo."]),
]);

const temas = [...new Set(FINAL.map((q) => q[4]))];
await guarda("evaluaciones/Evaluacion-ARVEO-CRM.docx", "Evaluación de conocimientos", "Capacitación ARVEO CRM", [
  h1("Evaluación final"), p("Nombre: ______________________________     Perfil: __________________     Fecha: ______________"), p(`Son ${FINAL.length} preguntas. Elige una respuesta en cada una. Se aprueba con 80% (${Math.ceil(FINAL.length * 0.8)} aciertos). Un asesor puede omitir las marcadas con «administración»: se califica sobre las que contestó.`),
  temas.map((t) => [h(2, t), FINAL.map((q, i) => q[4] === t && pregunta([`${q[0]}${q[5] ? " (administración)" : ""}`, ...q.slice(1)], i))]),
  h1("Preguntas por módulo"), p("Úsalas al terminar cada módulo."), MODULOS.map((m) => [h(2, m.nombre), m.preguntas.map(pregunta)]),
  h1("Casos sobre procesos"), p("Resuélvanlos en la copia de práctica. El instructor revisa el resultado."), PROCESOS.map((x, i) => [h(3, `Caso ${i + 1}. ${x.t}`), p(x.situacion), p("Escribe qué módulos usarías, en qué orden y qué dato registrarías en cada uno:"), p("______________________________________________________________________"), p("______________________________________________________________________")]),
  h1("Respuestas para el instructor"), h(2, "Evaluación final"), clave(FINAL), MODULOS.map((m) => [h(2, m.nombre), clave(m.preguntas)]), h(2, "Casos sobre procesos"), tabla(["Caso", "Orden correcto", "Quedó bien si"], PROCESOS.map((x, i) => [String(i + 1), x.pasos.map(([m]) => mod(m).nombre).join(" → "), x.comprobar]), [900, 4600, 4580]),
]);

await guarda("inventario-modulos/Inventario-de-modulos-ARVEO-CRM.docx", "Inventario de módulos", "Qué hay en ARVEO CRM y en qué estado está", [
  h1("Resumen"), p("Se recorrieron todas las pantallas con dos perfiles, dirección y asesor, en una copia de práctica con la misma versión y configuración de módulos de ARVEO CRM."), tabla(["Módulo", "Estado", "Perfiles"], MODULOS.map((m) => [m.nombre, `${m.estado}. ${ESTADOS[m.estado]}${m.acceso === "admin" ? `; además 5. ${ESTADOS[5]}` : ""}`, quien(m)]), [2300, 5180, 2600]),
  h(2, "Cómo leer el estado"), vin(Object.entries(ESTADOS).map(([k, v]) => [b(`${k}. `), v])), p("Ningún módulo visible quedó en los estados 3 o 4. Sí hay partes con límites: están indicadas en cada módulo."),
  h(2, "Ocultos hoy: no se enseñan"), tabla(["Módulo", "Qué es"], OCULTOS, [3000, 7080]),
  h1("Detalle por módulo"), MODULOS.map((m) => [h(2, m.nombre), tabla(["Dato", "Detalle"], [["Propósito", m.para], ["Qué puede hacer", m.pasos.map((x) => x.t).join("; ") + "."], ["Información", m.informacion], ["Se relaciona con", m.relacion.map((r) => mod(r).nombre).join(", ") || "Todos los módulos."], ["Qué hay que saber", m.saber], ["Errores comunes", m.errores.map(([e]) => e).join(" ")], ["Permisos", quien(m) + "."], ["Estado", ESTADOS[m.estado]], ...(m.limite ? [["Límites", m.limite]] : [])], [2300, 7780])]),
  h1("Permisos por perfil"), tabla(["Perfil", "Puede", "No le corresponde"], PERFILES.map((x) => [`${x.nombre} (${x.sistema})`, x.hace.join(" "), x.nohace.join(" ")]), [2100, 4000, 3980]), h(2, "Límites del material"), vin(LIMITACIONES),
]);
