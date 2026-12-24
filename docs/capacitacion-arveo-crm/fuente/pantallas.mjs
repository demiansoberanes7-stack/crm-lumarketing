/**
 * Las capturas del curso: qué abrir, qué señalar y qué dice cada número.
 * `crop` recorta la imagen alrededor de lo señalado (margen en puntos).
 * `marks` es [elemento, texto]; el orden da el número. Una sola fuente para la
 * presentación, el PowerPoint, el manual y la guía.
 */
const btn = (p, name) => p.locator("main, [role=dialog]").getByRole("button", { name }).first();
const nav = (p, name) => p.locator("aside").first().getByRole("link", { name, exact: false }).first();
const text = (p, t) => p.locator("main").getByText(t, { exact: false }).first();
const dlg = (p) => p.getByRole("dialog").last();
const field = (p, label) => dlg(p).getByLabel(label).first();
const dbtn = (p, name) => dlg(p).getByRole("button", { name }).last();
const click = (l) => l.click();

export const SHOTS = {
  login: { crop: 210, url: "/login", who: null, title: "Entrada al sistema", marks: [
    [(p) => p.getByLabel("Correo"), "Escribe tu correo de trabajo."],
    [(p) => p.getByLabel("Contraseña"), "Escribe tu contraseña."],
    [(p) => p.getByRole("button", { name: "Entrar" }), "Pulsa «Entrar»."],
    [(p) => p.getByText("¿Olvidaste tu contraseña?"), "Si no la recuerdas, avisa a tu administrador para que te dé una nueva."]] },
  principal: { url: "/dashboard", title: "Las partes de la pantalla", marks: [
    [(p) => p.locator("aside nav").first(), "Menú: aquí están todos los módulos, agrupados por tema."],
    [(p) => p.locator("header").first().getByRole("button", { name: /Buscar/ }).last(), "Buscador: encuentra personas, propiedades y cotizaciones por nombre o teléfono."],
    [(p) => p.locator("header").first().getByLabel("Agente"), "Acceso directo a Markitos, el asistente (solo administración)."],
    [(p) => p.locator("header").first().getByLabel(/Bandeja/), "Mensajes sin leer. El número indica cuántos esperan."],
    [(p) => p.locator("header").first().getByLabel(/Tema/), "Cambia entre pantalla clara y oscura."],
    [(p) => p.locator("aside").first().getByText(/En línea/), "Tu nombre: aquí cambias tu contraseña o cierras sesión."]] },
  buscador: { crop: 110, url: "/dashboard", title: "Buscar en todo el sistema", do: async (p) => { await p.waitForTimeout(600); await p.keyboard.press("Control+k"); await p.waitForTimeout(400); await p.keyboard.type("Laura"); }, marks: [
    [(p) => dlg(p).getByRole("textbox").or(dlg(p).getByRole("combobox")).first(), "Escribe un nombre, un teléfono o un folio."],
    [(p) => dlg(p).getByRole("option").or(dlg(p).getByRole("button").filter({ hasText: "526640000101" })).first(), "Toca un resultado para abrirlo. A la derecha dice en qué módulo está."]] },
  usuario: { url: "/dashboard", title: "Tu menú personal", do: (p) => click(p.locator("aside").first().getByLabel(/^Cuenta y avatar/)), marks: [
    [(p) => p.getByText("Cambiar contraseña").first(), "Cambia tu contraseña cuando quieras."],
    [(p) => p.getByText("Cerrar sesión").first(), "Sal del sistema al terminar, sobre todo en un equipo compartido."]] },
  cuenta: { crop: 130, url: "/cuenta", title: "Mi cuenta", marks: [
    [(p) => p.getByLabel("Contraseña actual"), "Tu contraseña de hoy."],
    [(p) => p.getByLabel("Contraseña nueva", { exact: true }), "La nueva: al menos 8 caracteres."],
    [(p) => btn(p, "Guardar contraseña"), "Al guardar se cierran tus sesiones en otros equipos."]] },
  movil: { url: "/dashboard", mobile: true, who: "ana", title: "El sistema en el celular", do: (p) => click(p.locator("header").first().getByRole("button", { name: /menú/i }).first()), marks: [
    [(p) => p.locator("aside").first().getByText("Calendario").first(), "Toca las tres rayas de arriba para abrir el menú y elige el módulo."]] },
  markitos: { url: "/inicio", title: "Markitos, el asistente", do: async (p) => { await p.getByPlaceholder(/Pregunta, crea/).fill("Agregar nota a Laura Muestra: prefiere visitas por la tarde"); await p.keyboard.press("Enter"); await p.waitForTimeout(3500); }, marks: [
    [(p) => btn(p, /Nueva conversación/), "Empieza una conversación nueva para otro tema."],
    [(p) => p.locator("main").getByText(/^Agregar nota a Laura/).last(), "Lo que pediste, con el nombre completo de la persona."],
    [(p) => p.locator("main").getByText(/Nota agregada/).last(), "La respuesta te dice qué hizo. Léela siempre."],
    [(p) => p.getByPlaceholder(/Pregunta, crea/), "Escribe aquí tu pregunta o tu orden."]] },
  dashboard: { url: "/dashboard", title: "Dashboard", marks: [
    [(p) => p.locator("main select").first(), "Elige un asesor o todo el equipo (solo administración)."],
    [(p) => btn(p, "30 días"), "Elige el periodo que quieres revisar."],
    [(p) => text(p, "Mensajes sin abrir"), "Mensajes que nadie ha abierto."],
    [(p) => text(p, "Prospectos nuevos"), "Personas nuevas registradas en el periodo."],
    [(p) => text(p, "Tareas sin concluir"), "Pendientes que siguen abiertos."],
    [(p) => text(p, "Ingresos registrados"), "Dinero que ya se registró como cobrado."]] },
  dashboard_asesor: { url: "/dashboard", who: "ana", title: "El Dashboard de un asesor", marks: [
    [(p) => text(p, /Tus métricas/i), "Un asesor ve solo sus propios números."],
    [(p) => nav(p, "Dashboard"), "Su menú tiene menos módulos que el de administración."]] },
  bandeja: { url: "/inbox", title: "Bandeja", do: async (p) => { await click(p.locator("main").getByText("Laura Muestra").first()); await p.waitForTimeout(900); }, marks: [
    [(p) => btn(p, /^No leídas/), "Filtra: mensajes no leídos o que esperan respuesta."],
    [(p) => p.locator("main").getByText("Jorge Ensayo").first(), "Lista de conversaciones. El número indica mensajes sin leer."],
    [(p) => p.locator("main").getByText(/¿Le gustaría visitarla/).last(), "La conversación completa con esa persona."],
    [(p) => p.locator("main").getByLabel("Adjuntar archivo"), "Adjunta un archivo, una ficha de propiedad o un contacto."],
    [(p) => p.locator("main").getByPlaceholder("Escribe una respuesta…"), "Escribe tu respuesta y pulsa el botón de enviar."],
    [(p) => p.locator("main").getByLabel("Asesor responsable de la conversación"), "Quién atiende a esta persona."]] },
  pipeline: { url: "/pipeline", title: "Pipeline", marks: [
    [(p) => p.locator("main select, main button").filter({ hasText: /^Venta/ }).first().or(p.locator("main [role=combobox]").first()).first(), "Elige el tablero: Venta, Exclusiva, Renta u otro."],
    [(p) => btn(p, /Agregar cliente/), "Agrega una oportunidad nueva."],
    [(p) => text(p, "Visita agendada"), "Cada columna es un paso del proceso."],
    [(p) => p.locator("main").getByText("Carlos Prueba").first(), "Cada tarjeta es una persona. Arrástrala a otra columna cuando avance."],
    [(p) => p.getByPlaceholder("Buscar nombre o teléfono…"), "Busca una tarjeta por nombre o teléfono."]] },
  pipeline_ficha: { url: "/pipeline", title: "Ficha de una oportunidad", do: (p) => click(p.locator("main").getByText("Laura Muestra").first()), marks: [
    [(p) => dlg(p).getByLabel("Asesor responsable del trato"), "Quién le da seguimiento."],
    [(p) => dlg(p).getByText("Abrir conversación"), "Va directo a sus mensajes (solo con acceso a la Bandeja)."],
    [(p) => dlg(p).getByLabel("Editar el monto"), "Anota el monto de la operación."],
    [(p) => dbtn(p, "Alta"), "Marca qué tan urgente es."],
    [(p) => dlg(p).getByLabel("Mover a Negociación"), "Cambia de etapa sin arrastrar la tarjeta."]] },
  prospectos: { url: "/prospectos", title: "Prospectos", marks: [
    [(p) => btn(p, /Nuevo prospecto/), "Registra a una persona nueva."],
    [(p) => p.getByPlaceholder(/Buscar prospecto/), "Busca antes de registrar, para no duplicar."],
    [(p) => p.locator("main").getByText("Raúl Modelo").first(), "Toca la tarjeta para abrir su ficha completa."],
    [(p) => btn(p, /Convertir a cliente/), "Pásalo a Clientes cuando ya contrató."]] },
  prospecto_nuevo: { crop: 110, url: "/prospectos", title: "Registrar un prospecto", do: async (p) => { await click(btn(p, /Nuevo prospecto/)); await field(p, "Nombre").fill("Persona de Ejemplo"); await field(p, "Teléfono con código de país").fill("52 664 000 0199"); }, marks: [
    [(p) => field(p, "Nombre"), "Nombre completo."],
    [(p) => field(p, "Teléfono con código de país"), "Teléfono con 52 al inicio para México."],
    [(p) => field(p, "Tipo de contacto"), "Venta, Exclusiva o Renta: decide a qué tablero entra."],
    [(p) => dlg(p).getByText("Seguimiento", { exact: true }).first(), "Segunda parte: responsable, origen y etapa."],
    [(p) => dbtn(p, "Guardar como borrador"), "Úsalo si te falta un dato."],
    [(p) => dbtn(p, "Crear prospecto"), "Guarda y crea su tarjeta en el Pipeline."]] },
  clientes: { url: "/contacts", title: "Clientes", do: (p) => click(p.locator("main").getByText("Marta Simulada").first()), marks: [
    [(p) => dlg(p).getByText("Etapa", { exact: true }).first(), "Sus datos: teléfono, etapa, tipo y responsable."],
    [(p) => dlg(p).getByLabel("Registrar nota en el historial"), "Escribe lo que pasó en la llamada o visita."],
    [(p) => dbtn(p, "Registrar nota"), "Guarda la nota. Queda con fecha y autor."],
    [(p) => dbtn(p, "Editar cliente"), "Corrige sus datos."]] },
  calendario: { url: "/bookings", title: "Calendario", marks: [
    [(p) => btn(p, "Semana"), "Cambia la vista: mes, semana o día."],
    [(p) => btn(p, "Nueva actividad"), "Agenda una cita u otra actividad."],
    [(p) => btn(p, "Tarea"), "Muestra solo un tipo de actividad."],
    [(p) => btn(p, /Ver el viernes, 25/), "Toca un día para ver todo lo que tiene."],
    [(p) => text(p, "Próximas citas"), "Las siguientes citas, de la más cercana a la más lejana."]] },
  cita_nueva: { url: "/bookings", h: 1130, title: "Agendar una cita", do: (p) => click(btn(p, "Nueva actividad")), marks: [
    [(p) => p.getByLabel("Tipo de actividad").last(), "Qué vas a agendar."],
    [(p) => p.getByLabel("Contacto asociado"), "Con quién. Elígelo de la lista para que quede ligado a su ficha."],
    [(p) => p.getByLabel("Responsable de la cita"), "Quién la atiende."],
    [(p) => p.getByLabel("Fecha", { exact: true }), "Día y hora. El sistema avisa si el espacio está ocupado."],
    [(p) => p.getByLabel("Lugar o modalidad"), "Dónde es, o si es por teléfono."],
    [(p) => btn(p, "Crear cita"), "Guarda la cita."]] },
  cita_detalle: { crop: 130, url: "/bookings", title: "Detalle de una cita", do: (p) => click(p.locator("main").getByText("Visita a Casa Jardín Demo").last()), marks: [
    [(p) => dlg(p).getByLabel("Reagendar"), "Cambia el día o la hora."],
    [(p) => dlg(p).getByRole("link", { name: /WhatsApp/ }), "Toca el teléfono para escribirle por WhatsApp."],
    [(p) => dlg(p).getByLabel("Editar notas"), "Los lápices corrigen un dato a la vez."],
    [(p) => dlg(p).getByText("Más acciones"), "Aquí marcas si se realizó, si no asistió o si se cancela."]] },
  cotizador: { url: "/quotes", title: "Cotizador", do: (p) => click(p.locator("main").getByText("COT-0001").first()), marks: [
    [(p) => btn(p, /Nueva Cotización/), "Haz una cotización nueva."],
    [(p) => p.getByPlaceholder(/Buscar folio/), "Busca por folio, cliente o monto."],
    [(p) => btn(p, /Ver PDF/), "Revisa el documento antes de enviarlo."],
    [(p) => btn(p, "Aprobar"), "Regístrala como aceptada cuando el cliente diga que sí."],
    [(p) => btn(p, /Enviar por WhatsApp/), "Elige la conversación y envíala."]] },
  cotizacion_nueva: { crop: 170, url: "/quotes", h: 1350, title: "Hacer una cotización", do: (p) => click(btn(p, /Nueva Cotización/)), marks: [
    [(p) => dlg(p).getByLabel("Contacto asociado"), "Para quién es."],
    [(p) => dlg(p).getByPlaceholder("Nombre del item").or(dlg(p).getByLabel("Nombre del item")).first(), "Qué cobras, o elígelo del inventario."],
    [(p) => dbtn(p, /Agregar item/), "Agrega otro concepto."],
    [(p) => dlg(p).getByText("IVA (%)").last(), "El sistema suma el IVA y el total."],
    [(p) => dbtn(p, "Crear cotización"), "Se guarda como borrador; todavía no se envía."]] },
  propiedades: { url: "/catalog", title: "Propiedades", marks: [
    [(p) => btn(p, /AGREGAR A CATALOGO/), "Registra una propiedad nueva."],
    [(p) => btn(p, "Tabla"), "Cambia entre tarjetas y lista."],
    [(p) => p.getByPlaceholder(/Buscar título/), "Busca por nombre, clave, ciudad o precio."],
    [(p) => p.locator("main").getByText("Casa Jardín D").first(), "Cada tarjeta muestra precio, zona, recámaras y asesor."],
    [(p) => p.locator("main").getByLabel(/^Editar/).first(), "El lápiz corrige los datos."]] },
  propiedad_nueva: { crop: 125, url: "/catalog", h: 1250, title: "Registrar una propiedad", do: async (p) => { await click(btn(p, /AGREGAR A CATALOGO/)); await field(p, "Tipo de operación").evaluate((e) => e.scrollIntoView({ block: "center" })); }, marks: [
    [(p) => dlg(p).getByText("Características y descripción").first(), "Son cuatro pasos. Aquí ves en cuál vas."],
    [(p) => field(p, "Tipo de propiedad"), "Casa, departamento, terreno, local…"],
    [(p) => field(p, "Tipo de operación"), "Venta o renta."],
    [(p) => field(p, /^Precio/), "Precio, comisión y moneda."],
    [(p) => dbtn(p, "Siguiente"), "Continúa al siguiente paso."]] },
  volantes: { url: "/volantes", title: "Volantes", do: (p) => click(btn(p, /Nuevo volante/)), marks: [
    [(p) => dlg(p).getByLabel("Marca", { exact: true }), "Escribe la marca, los textos y elige los colores."],
    [(p) => dlg(p).getByText("Subir foto").first(), "Agrega la foto."],
    [(p) => dlg(p).getByLabel(/Nombre para encontrarlo/), "Ponle un nombre para encontrarlo después."],
    [(p) => dbtn(p, "Guardar"), "Guarda tu diseño."],
    [(p) => dbtn(p, /Descargar PDF/), "Descarga la hoja con cuatro volantes para imprimir."]] },
  contabilidad: { url: "/balance", title: "Contabilidad", marks: [
    [(p) => p.locator("main").getByText("Crédito", { exact: true }).first(), "Balance, Crédito (te deben), Deudas (debes) y Resumen."],
    [(p) => btn(p, "Registrar Pago"), "Anota dinero que entró."],
    [(p) => btn(p, "Registrar Gasto"), "Anota dinero que salió."],
    [(p) => btn(p, "Aplicar periodo"), "Elige las fechas que quieres revisar."],
    [(p) => btn(p, "Marcar pagado"), "Marca una cuenta como cobrada."]] },
  credito: { url: "/balance", title: "Crédito: lo que te deben", do: (p) => click(p.locator("main").getByText("Crédito", { exact: true }).first()), marks: [
    [(p) => text(p, "Te deben en total"), "Todo lo que falta por cobrar."],
    [(p) => text(p, "Vencido"), "Pagos que ya debieron hacerse."],
    [(p) => btn(p, "Registrar cobro"), "Anota el pago cuando lo recibas."]] },
  tareas: { url: "/tareas", h: 960, title: "Tareas", do: (p) => click(p.locator("main").getByText("Publicar en la web").first()), marks: [
    [(p) => btn(p, "Nueva tarea"), "Crea un pendiente."],
    [(p) => p.getByPlaceholder(/Buscar tarea/), "Busca por tarea, persona o fecha."],
    [(p) => p.locator("main").getByLabel("Editar estado"), "Cambia su estado con el lápiz."],
    [(p) => p.locator("main").getByLabel("Editar responsable"), "Quién la hace."],
    [(p) => btn(p, /Marcar finalizada/), "Ciérrala cuando esté hecha."]] },
  tarea_nueva: { crop: 80, url: "/tareas", title: "Crear una tarea", do: (p) => click(btn(p, "Nueva tarea")), marks: [
    [(p) => p.locator("select").filter({ hasText: "Sin proyecto" }).last(), "Elige un proyecto, o déjala suelta."],
    [(p) => p.getByLabel("Título").first(), "Empieza con un verbo: «Llamar a…»."],
    [(p) => p.getByLabel("Responsable").first(), "Una sola persona responsable."],
    [(p) => p.getByLabel("Fecha límite").first(), "Sin fecha, la tarea se olvida."],
    [(p) => btn(p, "Crear tarea"), "Guarda la tarea."]] },
  proyectos: { url: "/projects", title: "Proyectos", marks: [
    [(p) => btn(p, /Nuevo Proyecto/), "Crea un proyecto."],
    [(p) => p.locator("main").getByText("Venta de Casa Jardín Demo").first(), "Toca un proyecto para abrirlo."],
    [(p) => p.locator("main").getByText("0%").first(), "Su avance, según las etapas terminadas."],
    [(p) => p.locator("main").getByText(/Archivados/).first(), "Los proyectos guardados que ya no están activos."]] },
  proyecto_detalle: { url: "/projects", title: "Dentro de un proyecto", do: (p) => click(p.locator("main").getByText("Venta de Casa Jardín Demo").first()), marks: [
    [(p) => btn(p, "Editar proyecto"), "Cambia fechas, responsable o prioridad."],
    [(p) => text(p, "Kanban de tareas"), "Las tareas del proyecto, en columnas."],
    [(p) => btn(p, /Dar por concluida/), "Termina una tarea."],
    [(p) => btn(p, "Volver a proyectos"), "Regresa a la lista."]] },
  estrategias: { url: "/hojas", title: "Estrategias (hojas de cálculo)", do: async (p) => { await click(p.locator("main").getByText("Plan de promoción").first()); await p.waitForTimeout(1500); }, marks: [
    [(p) => p.getByLabel("Contenido de la celda"), "Escribe aquí el dato o la fórmula de la celda elegida."],
    [(p) => p.getByRole("button", { name: "Compartir" }).first(), "Decide quién puede verla o editarla."],
    [(p) => p.getByRole("button", { name: "Descargar" }).first(), "Llévatela a Excel."],
    [(p) => p.getByText("Guardado", { exact: true }).first(), "Se guarda sola. Espera a leer «Guardado» antes de salir."],
    [(p) => p.getByRole("button", { name: "Agregar hoja" }), "Agrega otra hoja al mismo archivo."]] },
  expedientes: { url: "/expedientes", title: "Expedientes", do: (p) => click(p.locator("main").getByText("Expediente Marta").first()), marks: [
    [(p) => btn(p, "Nuevo expediente"), "Abre un expediente nuevo."],
    [(p) => btn(p, "Nueva carpeta"), "Ordena los documentos en carpetas."],
    [(p) => p.locator("main").getByText("Subir PDF").first(), "Sube los documentos en PDF."],
    [(p) => text(p, "Balance de la negociación"), "Ganancia y gastos de la operación (solo administración)."]] },
  contratos: { url: "/contratos", title: "Contratos", marks: [
    [(p) => p.locator("main select").first(), "Elige el tipo de documento."],
    [(p) => p.locator("main").getByPlaceholder("Escribe un nombre o teléfono").first(), "Elige al cliente para llenar sus datos."],
    [(p) => text(p, /Faltan \d+ campos/), "Datos que todavía faltan."],
    [(p) => text(p, "Vista previa"), "Así va quedando el documento."],
    [(p) => btn(p, "Guardar contrato"), "Guárdalo para seguir después."],
    [(p) => btn(p, /Descargar/), "Descárgalo en PDF o Word."]] },
  alianzas: { url: "/suppliers", title: "Alianzas", marks: [
    [(p) => btn(p, /Nuevo proveedor/), "Registra una alianza."],
    [(p) => p.getByPlaceholder(/Buscar proveedor/), "Busca por nombre, giro o teléfono."],
    [(p) => p.locator("main").getByText("Notaría Ejemplo 1").first(), "Datos de contacto y calificación."],
    [(p) => p.locator("main").getByRole("button", { name: /Archivar/ }).first().or(p.locator("main button").nth(2)).first(), "Edita, archiva o elimina."]] },
  laboratorio: { url: "/lab", title: "Laboratorio", marks: [
    [(p) => text(p, /Sandbox/), "Todo aquí es de prueba: ningún cliente recibe estos mensajes."],
    [(p) => p.getByPlaceholder("Escribe tu pregunta…"), "Escribe como si fueras un cliente."],
    [(p) => btn(p, "Nueva conversación"), "Empieza otra prueba desde cero."],
    [(p) => p.locator("main").getByText("Recorrido del bot", { exact: true }).first(), "Explica qué hace el agente con cada mensaje."]] },
  inteligencia: { url: "/inteligencia", title: "Inteligencia", marks: [
    [(p) => p.getByPlaceholder(/Escribe una keyword/), "Escribe el tema que quieres investigar."],
    [(p) => btn(p, "Analizar"), "Consulta las fuentes públicas."]] },
  roles: { url: "/settings/roles", title: "Ajustes: equipo y roles", do: async (p) => { await p.getByRole("button", { name: /Hacer administrador a Ana/ }).scrollIntoViewIfNeeded(); }, marks: [
    [(p) => btn(p, "Crear cuenta"), "Da de alta a una persona."],
    [(p) => p.getByRole("button", { name: /Hacer administrador a Ana/ }), "Nombra administrador."],
    [(p) => p.getByRole("button", { name: /Contraseña nueva para Ana/ }), "Da una contraseña temporal a quien la olvidó."],
    [(p) => p.getByRole("button", { name: /Eliminar a Ana/ }), "Da de baja: la persona sale del sistema en ese momento."]] },
  ajustes: { url: "/settings/business", title: "Ajustes: datos de la empresa", marks: [
    [(p) => p.locator("main").getByText("Datos de Empresa").first(), "Elige la sección. Un asesor no ve estas opciones."],
    [(p) => p.getByText("Cambiar logo"), "El logo que sale en cotizaciones y documentos."],
    [(p) => p.getByText("Etiqueta del primer tipo"), "Cómo se llaman los tipos de contacto."]] },
};
