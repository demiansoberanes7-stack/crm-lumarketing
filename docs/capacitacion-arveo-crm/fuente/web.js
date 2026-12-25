const { CURSO, ESTADOS, BIENVENIDA, PRIMEROS, PROCESOS, IA, ATENCION, TRABAJO, INDICADORES, PERFILES, OCULTOS, GLOSARIO, AYUDA, REGLAS, SIMULACIONES, ORDENAR, FINAL, LIMITACIONES, MODULOS, FOTOS, MARCAS, ICONOS } = DATOS;
const $ = (s) => document.querySelector(s);
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat(9).filter((k) => k != null && k !== false));
  return e;
}
const ico = (n) => { const t = document.createElement("template"); t.innerHTML = ICONOS[n]; const s = t.content.firstChild; s.setAttribute("aria-hidden", "true"); return s; };

/* Avance: se guarda en este navegador. Si no se puede, el curso sigue funcionando sin guardarlo. */
const LLAVE = "arveo-capacitacion-1";
let estado = { perfil: "asesor", hechos: {}, final: null };
try { estado = { ...estado, ...JSON.parse(localStorage.getItem(LLAVE) ?? "{}") }; } catch { /* sin guardado */ }
const guardar = () => { try { localStorage.setItem(LLAVE, JSON.stringify(estado)); } catch { /* sin guardado */ } };

const mod = (id) => MODULOS.find((m) => m.id === id);
const esMio = (m) => estado.perfil !== "asesor" || m.acceso === "todos";
const rolDe = (m) => (m.acceso === "todos" ? "Todos los perfiles" : "Solo administración y dirección");

const PAGINAS = [
  { id: "inicio", t: "Portada", g: "Empieza aquí", i: "House", libre: true, ver: portada },
  { id: "bienvenida", t: "1. Bienvenida", g: "Empieza aquí", i: "BookOpen", ver: bienvenida },
  { id: "primeros-pasos", t: "2. Primeros pasos", g: "Empieza aquí", i: "LogIn", ver: primeros },
  { id: "modulos", t: "3. Índice de módulos", g: "Módulos", i: "ClipboardCheck", libre: true, ver: indice },
  ...MODULOS.map((m) => ({ id: "modulo-" + m.id, t: m.nombre, g: "Módulos", i: m.icono, m, ver: () => modulo(m) })),
  { id: "procesos", t: "Procesos completos", g: "Trabajo diario", i: "Route", ver: procesos },
  { id: "atencion", t: "Atención a clientes", g: "Trabajo diario", i: "HeartHandshake", ver: atencion },
  { id: "organizacion", t: "Agenda, tareas y proyectos", g: "Trabajo diario", i: "CalendarDays", ver: organizacion },
  { id: "asistente-ia", t: "Inteligencia artificial", g: "Trabajo diario", i: "Bot", ver: asistente },
  { id: "indicadores", t: "Reportes e indicadores", g: "Trabajo diario", i: "Gauge", ver: indicadores },
  { id: "perfiles", t: "Guía por perfil", g: "Trabajo diario", i: "UserRound", ver: perfiles },
  { id: "practica", t: "Práctica en pantalla", g: "Comprueba lo aprendido", i: "MousePointerClick", ver: practica },
  { id: "evaluacion", t: "Evaluación final", g: "Comprueba lo aprendido", i: "GraduationCap", ver: evaluacion },
  { id: "resumen", t: "Mi avance y resumen", g: "Comprueba lo aprendido", i: "Trophy", libre: true, ver: resumen },
  { id: "glosario", t: "Glosario", g: "Consulta", i: "BookOpen", libre: true, ver: glosario },
  { id: "ayuda", t: "Ayuda", g: "Consulta", i: "CircleHelp", libre: true, ver: ayuda },
];
const camino = () => PAGINAS.filter((p) => !p.m || esMio(p.m));
let actual = "inicio";

function ir(id, enFoco = true) {
  const p = PAGINAS.find((x) => x.id === id) ?? PAGINAS[0];
  actual = p.id;
  try { history.replaceState(null, "", "#" + actual); } catch { /* vista incrustada */ }
  document.body.classList.remove("abierto");
  $("main").replaceChildren(h("div", { class: "hoja" }, p.ver(), pie(p)));
  marco();
  scrollTo(0, 0);
  if (enFoco) { const t = $("main h1"); t.tabIndex = -1; t.focus({ preventScroll: true }); }
}
function hecho(id, valor = true) { estado.hechos[id] = valor; guardar(); marco(); }

function marco() {
  const lista = camino().filter((p) => !p.libre), n = lista.filter((p) => estado.hechos[p.id]).length;
  const pct = Math.round((n / lista.length) * 100);
  $("#donde").textContent = PAGINAS.find((p) => p.id === actual).t;
  $("#avance").replaceChildren(h("i", { role: "progressbar", "aria-label": "Avance del curso", "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100 }, h("b", { style: `width:${pct}%` })), `${pct}%`);
  const nav = $("#nav"), y = nav.parentElement.scrollTop;
  let grupo = "";
  nav.replaceChildren(...camino().flatMap((p) => {
    const b = h("button", { type: "button", "aria-current": p.id === actual ? "page" : null, onclick: () => ir(p.id) }, ico(p.i), p.t, estado.hechos[p.id] ? h("span", { class: "ok", title: "Terminado" }, ico("Check")) : null);
    const out = p.g === grupo ? [b] : [h("h2", {}, p.g), b];
    grupo = p.g;
    return out;
  }));
  nav.parentElement.scrollTop = y;
}
function pie(p) {
  const c = camino(), k = c.indexOf(p), a = c[k - 1], s = c[k + 1];
  return h("nav", { class: "pie", "aria-label": "Anterior y siguiente" },
    a ? h("button", { class: "boton claro", type: "button", onclick: () => ir(a.id) }, ico("ArrowLeft"), "Anterior") : h("span"),
    s ? h("button", { class: "boton", type: "button", onclick: () => { if (!p.libre && !p.m && p.id !== "evaluacion" && p.id !== "practica") hecho(p.id); ir(s.id); } }, "Siguiente", ico("ArrowRight")) : h("span"));
}

/* Piezas */
const entrada = (t, sub, extra) => h("header", { class: "entrada" }, h("h1", {}, t), sub && h("p", {}, sub), extra);
const bloque = (t, i, ...k) => h("section", { class: "bloque" }, h("h2", {}, i && ico(i), t), ...k);
const lista = (xs, i = "Check") => h("ul", { class: "lista" }, xs.map((x) => h("li", {}, ico(i), h("span", {}, x))));
const pasos = (xs) => h("ol", { class: "pasos" }, xs.map((x) => h("li", {}, h("span", {}, x))));
const nota = (t, i = "Lightbulb") => h("p", { class: "nota" }, ico(i), h("span", {}, t));
const plegable = (t, dentro, abierto) => h("details", { open: abierto }, h("summary", {}, t), h("div", {}, dentro));
const tabla = (cab, filas) => h("div", { class: "tabla", tabindex: 0, role: "region", "aria-label": cab.join(", ") }, h("table", {}, h("thead", {}, h("tr", {}, cab.map((c) => h("th", { scope: "col" }, c)))), h("tbody", {}, filas.map((f) => h("tr", {}, f.map((c, i) => h("td", {}, i ? c : h("b", {}, c))))))));
function captura(id) {
  const f = FOTOS[id];
  return h("figure", { class: "captura" + (f.angosta ? " angosta" : "") }, h("figcaption", {}, f.titulo),
    h("button", { class: "marco", type: "button", "aria-label": `Ampliar: ${f.titulo}`, onclick: () => ampliar(id) }, h("img", { src: f.src, width: f.w, height: f.h, alt: `Pantalla real: ${f.titulo}. ${f.marcas.map((m, i) => `${i + 1}: ${m}`).join(" ")}` }), h("span", { class: "lupa" }, ico("ZoomIn"), "Ampliar")),
    h("ol", { class: "leyenda" }, f.marcas.map((m, i) => h("li", {}, h("span", { class: "num" }, i + 1), h("span", {}, m)))));
}
function ampliar(id) {
  const f = FOTOS[id], d = $("dialog");
  d.replaceChildren(h("div", { class: "cab" }, h("b", {}, f.titulo), h("button", { class: "icono", type: "button", "aria-label": "Cerrar", onclick: () => d.close() }, ico("X"))), h("div", { class: "zoom" }, h("img", { src: f.src, alt: f.titulo, class: f.angosta ? "angosta" : null })));
  d.showModal();
}
/** Pregunta con respuesta inmediata. `alResponder` recibe si acertó. */
function pregunta([q, ops, ok, x], n, alResponder) {
  const aviso = h("div", { role: "status" });
  const botones = ops.map((o, i) => h("button", { class: "opcion", type: "button", onclick: () => {
    const bien = i === ok;
    botones.forEach((b, j) => { b.disabled = true; if (j === ok) { b.classList.add("bien"); b.prepend(ico("Check")); } });
    if (!bien) { botones[i].classList.add("mal"); botones[i].prepend(ico("X")); }
    aviso.className = "aviso " + (bien ? "bien" : "mal");
    aviso.replaceChildren(h("b", {}, bien ? "Correcto. " : "No es esa. "), bien ? x : `La respuesta es: «${ops[ok]}». ${x}`);
    alResponder?.(bien);
  } }, o));
  return h("div", { class: "pregunta" }, h("h3", {}, n ? `${n}. ${q}` : q), h("div", { class: "opciones" }, botones), aviso);
}
function cuestionario(preguntas, alTerminar) {
  const caja = h("div");
  const pinta = () => {
    let resp = 0, bien = 0;
    const fin = h("div", { role: "status" });
    caja.replaceChildren(...preguntas.map((p, i) => pregunta(p, i + 1, (ok) => {
      resp += 1; if (ok) bien += 1;
      if (resp < preguntas.length) return;
      const todo = bien === preguntas.length;
      fin.className = "aviso " + (todo ? "bien" : "mal");
      fin.replaceChildren(h("p", {}, h("b", {}, `Acertaste ${bien} de ${preguntas.length}. `), todo ? "Módulo comprobado." : "Repasa lo que falló y vuelve a intentarlo."),
        todo ? "" : h("button", { class: "boton claro", type: "button", style: "margin-top:12px", onclick: pinta }, "Intentar otra vez"));
      alTerminar?.(bien, preguntas.length);
    })), fin);
  };
  pinta();
  return caja;
}
function ordenar([titulo, bien]) {
  const caja = h("div", { class: "pregunta" });
  const pinta = () => {
    // Mezcla fija y siempre distinta del orden correcto.
    const mezcla = [...bien.filter((_, i) => i % 2), ...bien.filter((_, i) => !(i % 2))];
    let k = 0;
    const aviso = h("div", { role: "status" });
    const bs = mezcla.map((x) => h("button", { class: "opcion", type: "button", onclick: (e) => {
      const b = e.currentTarget;
      if (x === bien[k]) {
        k += 1; b.disabled = true; b.classList.add("bien"); b.prepend(h("b", {}, k + "."));
        aviso.className = k === bien.length ? "aviso bien" : ""; aviso.textContent = k === bien.length ? "Correcto: ese es el orden." : "";
      } else { aviso.className = "aviso mal"; aviso.textContent = "Todavía no. ¿Qué va antes?"; }
    } }, x));
    caja.replaceChildren(h("h3", {}, titulo), h("p", { style: "margin-bottom:12px" }, "Toca los pasos en el orden correcto."), h("div", { class: "opciones" }, bs), aviso, h("button", { class: "boton claro", type: "button", style: "margin-top:12px", onclick: pinta }, "Empezar de nuevo"));
  };
  pinta();
  return caja;
}
function simulacion([id, consigna, ok, x], n) {
  const f = FOTOS[id], zonas = MARCAS[id];
  const aviso = h("div", { role: "status" });
  const pon = (z, no) => h("span", { class: "zona" + (no ? " no" : ""), style: `left:${z[0] * 100}%;top:${z[1] * 100}%;width:${z[2] * 100}%;height:${z[3] * 100}%` });
  let fallos = 0;
  const lienzo = h("div", { class: "tocar", role: "group", "aria-label": f.titulo }, h("img", { src: f.practica, alt: f.titulo, width: f.w, height: f.h }));
  const acierta = () => { lienzo.append(pon(zonas[ok - 1])); aviso.className = "aviso bien"; aviso.replaceChildren(h("b", {}, "Correcto. "), x); };
  lienzo.addEventListener("click", (e) => {
    if (aviso.classList.contains("bien")) return;
    const r = lienzo.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height, m = 0.012;
    const dentro = (z) => px >= z[0] - m && px <= z[0] + z[2] + m && py >= z[1] - m && py <= z[1] + z[3] + m;
    lienzo.querySelectorAll(".no").forEach((q) => q.remove());
    if (dentro(zonas[ok - 1])) return acierta();
    fallos += 1;
    const otra = zonas.findIndex((z, i) => i !== ok - 1 && dentro(z));
    if (otra >= 0) lienzo.append(pon(zonas[otra], true));
    aviso.className = "aviso mal";
    aviso.textContent = (otra >= 0 ? `Eso es otra cosa: ${f.marcas[otra]} ` : "Ahí no es. ") + (fallos > 1 ? `Pista: ${f.marcas[ok - 1]}` : "Intenta otra vez.");
  });
  return h("div", { class: "pregunta" }, h("h3", {}, `${n}. ${consigna}`), h("div", { class: "desliza" }, lienzo), aviso, h("button", { class: "boton claro", type: "button", style: "margin-top:12px", onclick: () => { if (!aviso.classList.contains("bien")) acierta(); } }, "Mostrar la respuesta"));
}
const tarjeta = (i, t, p, id, extra) => h("button", { class: "tarjeta", type: "button", onclick: () => ir(id) }, ico(i), h("h3", {}, t), h("p", {}, p), extra);

/* Páginas */
function portada() {
  const sig = camino().find((p) => !p.libre && !estado.hechos[p.id]) ?? PAGINAS.find((p) => p.id === "resumen");
  const empezado = Object.values(estado.hechos).some(Boolean);
  return [
    entrada(CURSO.titulo, `${CURSO.subtitulo}. Elige tu perfil y avanza a tu ritmo: cada módulo trae la pantalla real, los pasos, un ejercicio y preguntas.`),
    bloque("¿Cuál es tu perfil?", "UserRound", h("div", { class: "rejilla" }, PERFILES.map((p) => h("button", { class: "tarjeta", type: "button", "aria-pressed": String(estado.perfil === p.id), style: estado.perfil === p.id ? "border:2px solid var(--oro)" : null, onclick: () => { poner(p.id); ir("inicio"); } }, h("h3", {}, p.nombre), h("p", {}, p.lema), h("div", { class: "etiquetas" }, h("span", { class: "etiqueta" }, `En el sistema: ${p.sistema}`), estado.perfil === p.id && h("span", { class: "etiqueta oro" }, ico("Check"), "Elegido")))))),
    h("p", { class: "fila", style: "margin-bottom:36px" }, h("button", { class: "boton", type: "button", onclick: () => ir(sig.id) }, empezado ? `Continuar: ${sig.t}` : "Empezar el curso", ico("ArrowRight")), h("button", { class: "boton claro", type: "button", onclick: () => ir("modulos") }, "Ver los módulos")),
    bloque("Reglas de oro", "Flag", lista(REGLAS)),
    nota(CURSO.aviso, "TriangleAlert"),
  ];
}
function bienvenida() {
  return [
    entrada("Bienvenida", BIENVENIDA.que),
    bloque("¿Para qué sirve?", "Target", h("p", {}, BIENVENIDA.paraque)),
    bloque("Qué ganas al usarlo", "Trophy", h("div", { class: "rejilla" }, BIENVENIDA.beneficios.map(([t, p]) => h("div", { class: "tarjeta" }, h("h3", {}, t), h("p", {}, p))))),
    bloque("Cómo se conecta todo", "Route", h("ol", { class: "camino" }, BIENVENIDA.relacion.map((x) => h("li", {}, x)))),
    bloque("Tu menú", "ClipboardCheck", h("p", { style: "margin-bottom:14px" }, `Con el perfil elegido vas a aprender ${MODULOS.filter(esMio).length} módulos.`), h("div", { class: "etiquetas" }, MODULOS.filter(esMio).map((m) => h("span", { class: "etiqueta" }, ico(m.icono), m.nombre)))),
  ];
}
function primeros() {
  return [entrada("Primeros pasos", "Entrar, moverte, buscar y salir. Con esto ya no te pierdes."),
    PRIMEROS.filter((p) => p.pantalla !== "bandeja" || estado.perfil !== "asesor").map((p, i) => bloque(`${i + 1}. ${p.t}`, null, h("div", { class: "dos", style: "margin-bottom:18px" }, pasos(p.s), h("div", {}, nota(p.nota))), captura(p.pantalla)))];
}
function indice() {
  const grupos = [...new Set(MODULOS.map((m) => m.grupo))];
  return [entrada("Los módulos", "Están en el mismo orden que el menú de ARVEO CRM."),
    grupos.map((g) => bloque(g, null, h("div", { class: "rejilla" }, MODULOS.filter((m) => m.grupo === g).map((m) => tarjeta(m.icono, m.nombre, m.lema, "modulo-" + m.id, h("div", { class: "etiquetas" }, h("span", { class: "etiqueta" + (m.acceso === "admin" ? " oro" : "") }, m.acceso === "admin" ? "Administración" : "Todos"), estado.hechos["modulo-" + m.id] && h("span", { class: "etiqueta" }, ico("Check"), "Terminado"))))))),
    bloque("Ocultos hoy", "Eye", h("p", {}, `Estos módulos existen, pero la empresa los tiene ocultos y no se enseñan aquí: ${OCULTOS.map(([n]) => n).join(", ")}.`))];
}
function modulo(m) {
  const id = "modulo-" + m.id;
  return [
    entrada(m.nombre, m.lema, h("div", { class: "etiquetas" }, h("span", { class: "etiqueta oro" }, ico(m.icono), m.grupo), h("span", { class: "etiqueta" }, rolDe(m)), h("span", { class: "etiqueta" }, ESTADOS[m.estado]))),
    !esMio(m) && nota("Este módulo es de administración. Con tu perfil no aparece en el menú.", "TriangleAlert"),
    bloque("¿Para qué sirve?", "Target", h("p", {}, m.para)),
    bloque("¿Cuándo debo utilizarlo?", "Flag", lista(m.cuando)),
    bloque("¿Cómo ingreso?", "LogIn", pasos(m.ingreso)),
    bloque("Conociendo la pantalla", "Eye", estado.perfil === "asesor" && h("p", { style: "margin-bottom:14px" }, "Las capturas se tomaron con un perfil de administración. En tu pantalla hay menos módulos en el menú y puede faltar algún botón."), m.pantallas.map(captura)),
    bloque("¿Cómo se utiliza?", "ListChecks", m.pasos.map((p, i) => plegable(p.t, pasos(p.s), i === 0))),
    bloque("¿Qué sucede después?", "Route", lista(m.despues, "ArrowRight"), m.relacion.length > 0 && h("div", { class: "etiquetas", style: "margin-top:16px;align-items:center" }, "Se relaciona con:", m.relacion.map(mod).filter(esMio).map((r) => h("button", { class: "etiqueta oro", type: "button", style: "border:0;min-height:34px", onclick: () => ir("modulo-" + r.id) }, ico(r.icono), r.nombre)))),
    bloque("Errores frecuentes", "TriangleAlert", h("div", { class: "pareja" }, m.errores.map(([e, s]) => h("div", {}, h("h3", {}, e), h("p", {}, s))))),
    bloque("Buenas prácticas", "Lightbulb", lista(m.practicas)),
    m.limite && h("section", { class: "bloque" }, nota(`Ten en cuenta: ${m.limite}`, "TriangleAlert")),
    bloque("Ejercicio práctico", "MousePointerClick", h("div", { class: "ejercicio" }, h("p", {}, h("b", {}, "Situación: "), m.ejercicio.situacion),
      h("div", {}, m.ejercicio.pasos.map((p) => h("label", {}, h("input", { type: "checkbox" }), h("span", {}, p)))),
      plegable("¿Cómo sé que lo hice bien?", h("p", {}, m.ejercicio.esperado)), h("p", {}, h("b", {}, "Reto: "), m.reto))),
    bloque("Comprobación de aprendizaje", "GraduationCap", cuestionario(m.preguntas, (b, n) => { if (b === n) hecho(id); }), h("p", { class: "fila" }, h("button", { class: "boton claro", type: "button", onclick: (e) => { hecho(id); e.currentTarget.replaceChildren(ico("Check"), "Terminado"); } }, estado.hechos[id] ? "Terminado" : "Marcar como terminado"))),
  ];
}
function procesos() {
  return [entrada("Procesos completos", "Cómo se usan varios módulos juntos en situaciones de todos los días."),
    PROCESOS.filter((p) => estado.perfil !== "asesor" || p.acceso === "todos").map((p, i) => plegable(p.t, h("div", { style: "display:grid;gap:18px" }, h("p", {}, h("b", {}, "Situación: "), p.situacion), h("p", {}, h("b", {}, "Datos que registras: "), p.datos),
      h("ol", { class: "flujo" }, p.pasos.map(([m, t]) => h("li", {}, h("span", { class: "punto" }, ico(mod(m).icono)), h("div", {}, esMio(mod(m)) ? h("button", { type: "button", onclick: () => ir("modulo-" + m) }, mod(m).nombre) : h("b", {}, `${mod(m).nombre} (administración)`), h("p", {}, t))))),
      nota(`Quedó bien si: ${p.comprobar}`, "Check")), i === 0)),
    h("div", { style: "height:24px" }), bloque("Practica el orden", "ListChecks", ORDENAR.filter((_, i) => i < 2 || estado.perfil !== "asesor").map(ordenar))];
}
function asistente() {
  return [entrada("Inteligencia artificial", IA.intro),
    estado.perfil === "asesor" && h("section", { class: "bloque" }, nota("Con el perfil de asesor hoy no usas estas herramientas. Te sirve saber cómo trabajan, porque algunos mensajes a tus clientes pueden venir del agente.", "TriangleAlert")),
    bloque("Las cuatro herramientas", "Bot", tabla(["Herramienta", "Para qué sirve", "Cuándo usarla", "Quién"], IA.herramientas)),
    bloque("Cómo pedir algo con claridad", "Lightbulb", tabla(["Incluye", "Así"], IA.pedir), h("div", { style: "height:16px" }), tabla(["En lugar de", "Escribe", "Por qué"], IA.ejemplos)),
    bloque("Lo que se revisa antes", "Eye", h("p", { style: "margin-bottom:12px" }, "Markitos actúa en cuanto pulsas Enter. Consulta con una persona responsable antes de pedir:"), lista(IA.autoriza, "TriangleAlert")),
    bloque("Cómo revisar una respuesta", "ClipboardCheck", pasos(IA.revision)),
    bloque("Sus límites", "TriangleAlert", lista(IA.limites, "ArrowRight")),
    bloque("Practica", "MousePointerClick", pregunta(["¿Cuál orden está mejor escrita?", ["Dile a Laura lo de la casa", "Envía la ficha de Casa Jardín Demo a Laura Muestra", "Casa Jardín"], 1, "Dice la acción, la propiedad y la persona completa."]), pregunta(["Un cliente pregunta si perderá su casa por una demanda. ¿Puede contestar la inteligencia artificial?", ["Sí", "No: lo revisa una persona responsable"], 1, "Los temas legales siempre los atiende una persona autorizada."]))];
}
function atencion() {
  return [entrada("Atención a clientes", "Cómo revisar, responder y no dejar a nadie esperando."),
    bloque("La rutina", "ListChecks", pasos(ATENCION.rutina)),
    bloque("Una buena respuesta tiene cuatro partes", "HeartHandshake", h("div", { class: "rejilla" }, ATENCION.formula.map(([t, p]) => h("div", { class: "tarjeta" }, h("h3", {}, t), h("p", {}, p))))),
    h("section", { class: "bloque" }, nota(ATENCION.asesor, "UserRound")),
    estado.perfil !== "asesor" && bloque("Dónde se hace", "MessagesSquare", captura("bandeja")),
    bloque("Practica respuestas", "MousePointerClick", ATENCION.casos.map((c) => pregunta([`El cliente escribe: «${c.m}»`, c.o, c.a, c.x])))];
}
function organizacion() {
  return [entrada("Agenda, tareas y proyectos", "Tres herramientas distintas que se complementan."),
    bloque("¿Cuál uso?", "Target", tabla(["Si…", "Usa"], TRABAJO.elegir)),
    bloque("Cómo se conectan", "Route", tabla(["Esto", "Hace esto"], TRABAJO.conexion)),
    bloque("El trabajo del día", "CalendarDays", captura("calendario"), captura("tareas"), captura("proyecto_detalle")),
    bloque("Practica", "MousePointerClick", pregunta(["Hay que llamar a un cliente el jueves a las 10:00.", ["Calendario", "Estrategias", "Volantes"], 0, "Tiene persona, día y hora: es una cita."]), pregunta(["Hay que vender una casa: juntar documentos, promoverla y cerrar.", ["Una tarea", "Un proyecto", "Una nota"], 1, "Son varios pasos con responsables."]), pregunta(["Una tarea venció ayer y sigue siendo necesaria.", ["La borro", "Cambio la fecha y aviso", "La ignoro"], 1, "Así la lista sigue diciendo la verdad."]))];
}
function indicadores() {
  return [entrada("Reportes e indicadores", "Qué significa cada número y qué hacer cuando cambia."),
    bloque("Dónde están", "ChartPie", captura(estado.perfil === "asesor" ? "dashboard_asesor" : "dashboard")),
    bloque("Uno por uno", "Gauge", INDICADORES.map(([n, q, s, b, a]) => plegable(n, h("div", { style: "display:grid;gap:8px" }, h("p", {}, q), h("p", {}, h("b", {}, "Si sube: "), s), h("p", {}, h("b", {}, "Si baja: "), b), h("p", {}, h("b", {}, "Qué hacer: "), a))))),
    bloque("Un ejemplo", "Lightbulb", h("p", {}, "Llegaron 40 prospectos y 10 tuvieron cita: «Prospecto a cita» es 25%. Si la semana anterior fue 40%, llegaron más personas pero se les dio menos seguimiento. Conviene revisar quién no ha recibido llamada.")),
    bloque("Practica", "MousePointerClick", pregunta(["«Primera respuesta» bajó de 40 a 8 minutos. ¿Es bueno?", ["Sí, contestamos más rápido", "No, bajó"], 0, "En este indicador, menos es mejor."]), pregunta(["Suben los prospectos y bajan las citas. ¿Qué revisas?", ["El seguimiento", "El logo", "Los volantes"], 0, "Llega gente, pero no avanza a la visita."]))];
}
function perfiles() {
  const p = PERFILES.find((x) => x.id === estado.perfil), otros = PERFILES.filter((x) => x !== p);
  const ficha = (x) => h("div", { style: "display:grid;gap:18px" }, h("p", {}, h("b", {}, "Ve: "), x.ve),
    h("div", { class: "dos" }, h("div", {}, h("h3", { style: "margin-bottom:8px" }, "Puede"), lista(x.hace)), h("div", {}, h("h3", { style: "margin-bottom:8px" }, "No le corresponde"), lista(x.nohace, "X"))),
    h("div", {}, h("h3", { style: "margin-bottom:8px" }, "Un día normal"), pasos(x.dia)),
    h("div", { class: "etiquetas" }, (x.modulos === "todos" ? MODULOS : x.modulos.map(mod)).map((m) => h("span", { class: "etiqueta" }, ico(m.icono), m.nombre))));
  return [entrada("Guía por perfil", "Cada persona ve lo que necesita para su trabajo. No todos los menús son iguales."),
    bloque(`Tu perfil: ${p.nombre}`, "UserRound", ficha(p)),
    bloque("Los otros perfiles", "Users", otros.map((x) => plegable(`${x.nombre} (${x.sistema})`, ficha(x))))];
}
function practica() {
  const sims = SIMULACIONES.filter(([id]) => estado.perfil !== "asesor" || !["bandeja", "contabilidad"].includes(id));
  return [entrada("Práctica en pantalla", "Toca la parte de la pantalla donde harías clic. Nada de lo que hagas aquí cambia el sistema."), sims.map((s, i) => simulacion(s, i + 1)),
    h("button", { class: "boton", type: "button", onclick: (e) => { hecho("practica"); e.currentTarget.replaceChildren(ico("Check"), "Terminado"); } }, "Terminé la práctica")];
}
function evaluacion() {
  const caja = h("div"), preguntas = FINAL.filter((p) => estado.perfil !== "asesor" || !p[5]);
  const inicio = () => {
    let resp = 0, bien = 0; const fallas = {};
    const fin = h("div", { role: "status" });
    let tema = "";
    caja.replaceChildren(...preguntas.flatMap((p, i) => {
      const q = pregunta(p, i + 1, (ok) => {
        resp += 1; if (ok) bien += 1; else fallas[p[4]] = (fallas[p[4]] ?? 0) + 1;
        cuenta.textContent = `Respondidas: ${resp} de ${preguntas.length}`;
        if (resp < preguntas.length) return;
        const pct = Math.round((bien / preguntas.length) * 100), pasa = pct >= 80;
        estado.final = Math.max(estado.final ?? 0, pct); guardar(); if (pasa) hecho("evaluacion");
        fin.replaceChildren(h("div", { class: "ejercicio" }, h("p", { class: "nota-final" }, `${pct}%`), h("h2", {}, pasa ? "Aprobaste el curso" : "Te falta poco"), h("p", {}, `Acertaste ${bien} de ${preguntas.length}. Se aprueba con 80%.`), Object.keys(fallas).length > 0 && h("p", {}, `Conviene repasar: ${Object.keys(fallas).join(", ")}.`), h("div", { class: "fila" }, h("button", { class: "boton", type: "button", onclick: () => ir("resumen") }, "Ver mi resumen"), h("button", { class: "boton claro", type: "button", onclick: () => { inicio(); scrollTo(0, 0); } }, "Repetir"))));
        fin.scrollIntoView({ block: "center" });
      });
      const sale = p[4] === tema ? [q] : [h("h2", { style: "margin:28px 0 14px" }, p[4]), q];
      tema = p[4];
      return sale;
    }), fin);
    cuenta.textContent = `Respondidas: 0 de ${preguntas.length}`;
  };
  const cuenta = h("span", { class: "etiqueta oro" });
  inicio();
  return [entrada("Evaluación final", `${preguntas.length} preguntas sobre el sistema, los procesos y casos reales. Se aprueba con 80% y puedes repetirla.`, h("div", { class: "etiquetas" }, cuenta, estado.final != null && h("span", { class: "etiqueta" }, `Tu mejor resultado: ${estado.final}%`))), caja];
}
function resumen() {
  const l = camino().filter((p) => !p.libre), falta = l.filter((p) => !estado.hechos[p.id]);
  return [entrada("Mi avance y resumen", `Has terminado ${l.length - falta.length} de ${l.length} partes.${estado.final != null ? ` Tu mejor evaluación: ${estado.final}%.` : ""}`),
    falta.length ? bloque("Te falta", "ListChecks", h("div", { class: "rejilla" }, falta.map((p) => tarjeta(p.i, p.t, p.m?.lema ?? "Continuar", p.id)))) : nota("Terminaste todo el curso. Vuelve cuando quieras consultar algo.", "Trophy"),
    h("div", { style: "height:32px" }),
    bloque("Lo esencial en una línea", "BookOpen", h("dl", {}, MODULOS.filter(esMio).map((m) => h("div", {}, h("dt", {}, m.nombre), h("dd", {}, m.lema + "."))))),
    bloque("Reglas de oro", "Flag", lista(REGLAS)),
    h("button", { class: "boton claro", type: "button", id: "borrar", onclick: (e) => { const b = e.currentTarget; if (!b.dataset.seguro) { b.dataset.seguro = 1; b.textContent = "¿Seguro? Toca otra vez para borrar mi avance"; return; } estado.hechos = {}; estado.final = null; guardar(); ir("inicio"); } }, "Borrar mi avance y empezar de cero")];
}
function glosario() {
  const dl = h("dl");
  const limpio = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const pinta = (q) => { const f = GLOSARIO.filter(([a, b]) => limpio(a + " " + b).includes(limpio(q))); dl.replaceChildren(...(f.length ? f.map(([a, b]) => h("div", {}, h("dt", {}, a), h("dd", {}, b))) : [h("p", {}, "No hay palabras con ese texto.")])); };
  pinta("");
  return [entrada("Glosario", "Las palabras que usa el sistema, explicadas sin tecnicismos."), h("input", { class: "buscar", type: "search", placeholder: "Buscar una palabra", "aria-label": "Buscar una palabra", oninput: (e) => pinta(e.target.value) }), dl];
}
function ayuda() {
  return [entrada("Ayuda", "Qué hacer cuando algo no sale como esperabas."), AYUDA.map(([q, a]) => plegable(q, h("p", {}, a))), h("div", { style: "height:28px" }), bloque("Sobre este curso", "BookOpen", lista([CURSO.aviso, ...LIMITACIONES], "ArrowRight"))];
}

function poner(p) { estado.perfil = p; guardar(); $("#perfil").value = p; marco(); }
$("#perfil").append(...PERFILES.map((p) => h("option", { value: p.id }, p.nombre)));
$("#perfil").value = estado.perfil;
$("#perfil").addEventListener("change", (e) => { poner(e.target.value); ir(camino().some((p) => p.id === actual) ? actual : "inicio", false); });
$("#abrir").addEventListener("click", () => { document.body.classList.add("abierto"); $("#nav button").focus(); });
$(".velo").addEventListener("click", () => document.body.classList.remove("abierto"));
addEventListener("keydown", (e) => { if (e.key === "Escape") document.body.classList.remove("abierto"); });
addEventListener("hashchange", () => { const id = location.hash.slice(1); if (id && id !== actual) ir(id); });
$("dialog").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
ir(location.hash.slice(1) || "inicio", false);
