/** Todo lo que no es un módulo: bienvenida, primeros pasos, procesos, IA, atención, perfiles, glosario, ayuda y evaluación final. */
export const CURSO = {
  titulo: "Capacitación ARVEO CRM",
  subtitulo: "Aprende a usarlo haciendo, paso a paso",
  aviso: "Todas las personas, teléfonos, propiedades y montos que aparecen son inventados. Haz los ejercicios en una copia de práctica o con registros de prueba, nunca con clientes reales.",
};

export const ESTADOS = {
  1: "Disponible y funcional",
  2: "Disponible con limitaciones",
  3: "En desarrollo",
  4: "Visible pero no funcional",
  5: "Deshabilitada para ciertos perfiles",
};

export const BIENVENIDA = {
  que: "ARVEO CRM es el lugar donde la empresa guarda y da seguimiento a sus clientes, propiedades, citas, tareas y cobros. CRM quiere decir «administración de la relación con los clientes».",
  paraque: "Para que cualquier persona del equipo sepa quién es cada cliente, qué se habló, qué sigue y quién lo atiende, sin buscar en libretas, chats personales o memoria.",
  beneficios: [
    ["Nada se pierde", "Cada llamada, mensaje y acuerdo queda en la ficha de la persona."],
    ["Todos saben qué sigue", "Las tareas y citas tienen responsable y fecha."],
    ["Respondes más rápido", "Los datos, precios y fotos están a un clic."],
    ["Se decide con números", "El Dashboard muestra qué va bien y qué necesita atención."],
  ],
  relacion: ["Llega un mensaje o una llamada", "Se registra en Prospectos", "Avanza en Pipeline", "Se agenda en Calendario", "Se cotiza en Cotizador", "Se cierra y pasa a Clientes", "Se trabaja en Proyectos y Tareas", "Se cobra en Contabilidad", "Se mide en Dashboard"],
};

export const PRIMEROS = [
  { t: "Entrar al sistema", pantalla: "login", s: ["Abre el navegador (Chrome, Edge o Safari).", "Escribe la dirección que te dio tu administrador.", "Escribe tu correo y tu contraseña.", "Toca «Entrar»."], nota: "Después de diez intentos equivocados la cuenta se bloquea diez minutos. Si no recuerdas tu contraseña, pide una temporal a tu administrador." },
  { t: "Conocer la pantalla", pantalla: "principal", s: ["A la izquierda está el menú con los módulos.", "Arriba están el buscador, los avisos de mensajes y el modo claro u oscuro.", "En el centro aparece el módulo que elegiste."], nota: "Si eres asesor verás menos opciones. Es normal: tu menú muestra lo que necesitas." },
  { t: "Moverte y regresar", pantalla: "movil", s: ["Toca un módulo del menú para entrar. El que estás usando se ve resaltado.", "Para volver, usa la flecha de la pantalla o toca otra vez el módulo en el menú.", "En el celular, toca las tres rayas de arriba para ver el menú."], nota: "Las ventanas se cierran con la «X» o con «Cancelar». Lo que no guardaste se pierde." },
  { t: "Buscar cualquier cosa", pantalla: "buscador", s: ["Toca «Buscar» arriba, o usa las teclas Ctrl y K (⌘ y K en Mac).", "Escribe un nombre, teléfono o folio.", "Toca el resultado. La etiqueta de la derecha dice en qué módulo está."], nota: "Un asesor solo encuentra lo que tiene asignado." },
  { t: "Ver los avisos", pantalla: "bandeja", s: ["La campana muestra cuántos mensajes hay sin leer.", "En el menú, el número junto a un módulo indica pendientes: mensajes en Bandeja, tareas abiertas en Tareas."], nota: "La campana abre la Bandeja, que hoy usa administración." },
  { t: "Cuidar tu cuenta y salir", pantalla: "usuario", s: ["Toca tu nombre, abajo a la izquierda.", "Elige «Cambiar contraseña» la primera vez que entres.", "Al terminar toca «Cerrar sesión» y confirma."], nota: "Cierra sesión siempre en una computadora compartida." },
];

/** `pasos`: [módulo, qué hacer]. */
export const PROCESOS = [
  { id: "prospecto-cliente", t: "De prospecto a cliente", acceso: "todos", situacion: "Una persona pregunta por una casa y, semanas después, contrata.", datos: "Nombre, teléfono con 52, tipo, origen, qué busca, monto.",
    pasos: [["prospectos", "Busca su teléfono. Si no existe, regístrala con tipo y origen."], ["pipeline", "Comprueba que su tarjeta está en la primera etapa."], ["calendario", "Agenda la visita."], ["pipeline", "Muévela cuando avance: visita, negociación, cierre."], ["clientes", "Al ganar la oportunidad aparece aquí. Lee su ficha y completa lo que falte."]],
    comprobar: "La persona está en Clientes, ya no en Prospectos, y su tarjeta está en la etapa de cierre ganado." },
  { id: "mensaje-seguimiento", t: "De mensaje recibido a seguimiento", acceso: "admin", situacion: "Llega un WhatsApp preguntando si una propiedad sigue disponible.", datos: "Respuesta, asesor, próximo paso con fecha.",
    pasos: [["bandeja", "Lee la conversación y responde dentro de las 24 horas."], ["propiedades", "Comprueba que sigue disponible y su precio."], ["bandeja", "Envía la ficha y asigna un asesor."], ["tareas", "Crea la tarea de seguimiento con fecha."], ["pipeline", "Mueve la tarjeta a la etapa correcta."]],
    comprobar: "La conversación ya no aparece en «Esperando respuesta» y hay una tarea con responsable." },
  { id: "cotizacion-venta", t: "De cotización a venta", acceso: "todos", situacion: "Un cliente pide precio por un servicio y lo acepta.", datos: "Conceptos, precios, vigencia, condiciones de pago.",
    pasos: [["cotizador", "Crea la cotización y revisa el PDF."], ["cotizador", "Envíala por WhatsApp o descárgala."], ["tareas", "Crea una tarea para llamar al día siguiente."], ["cotizador", "Cuando acepte, toca «Aprobar»."], ["proyectos", "Abre el proyecto que se creó solo y agrega fechas."], ["contabilidad", "Administración encuentra la cuenta por cobrar y registra el pago."]],
    comprobar: "La cotización está aprobada, existe el proyecto y la cuenta por cobrar tiene el mismo total." },
  { id: "proyecto-entrega", t: "De proyecto creado a proyecto terminado", acceso: "todos", situacion: "Hay que vender una casa con documentos, promoción y cierre.", datos: "Etapas, tareas, responsables y fechas.",
    pasos: [["proyectos", "Crea el proyecto y sus etapas."], ["tareas", "Crea las tareas y asigna responsables."], ["expedientes", "Guarda los documentos en PDF."], ["proyectos", "Concluye tareas y completa etapas."], ["proyectos", "Toca «Finalizar» y después «Archivar»."]],
    comprobar: "El avance llega a 100% y el proyecto aparece en «Archivados»." },
  { id: "tarea-completa", t: "De tarea asignada a tarea hecha", acceso: "todos", situacion: "Administración pide a un asesor que consiga unas escrituras.", datos: "Título, responsable, fecha, resultado.",
    pasos: [["tareas", "Se crea la tarea con responsable y fecha límite."], ["calendario", "El responsable la ve en su día."], ["tareas", "Cambia el estado a «Pendiente» al empezar."], ["clientes", "Anota en la ficha lo que resultó."], ["tareas", "Toca «Marcar finalizada y archivar»."]],
    comprobar: "Baja el número junto a Tareas y ya no aparece como vencida." },
  { id: "solicitud-atendida", t: "De solicitud de un cliente a solicitud atendida", acceso: "todos", situacion: "Un cliente pide copia de su contrato.", datos: "Qué pidió, quién lo resuelve, cuándo quedó.",
    pasos: [["clientes", "Abre su ficha y anota la solicitud."], ["tareas", "Crea la tarea ligada a esa persona."], ["contratos", "Busca su contrato guardado y descárgalo."], ["clientes", "Avísale y anota que se entregó."], ["tareas", "Cierra la tarea."]],
    comprobar: "Hay dos notas en su historial, la solicitud y la entrega, y ninguna tarea abierta." },
  { id: "actividad-reportes", t: "De actividad registrada a reporte", acceso: "todos", situacion: "Termina la semana y quieres ver resultados.", datos: "Etapas, resultado de citas, pagos y tareas cerradas.",
    pasos: [["pipeline", "Comprueba que cada tarjeta está en su etapa real."], ["calendario", "Marca las citas como «Realizada» o «No asistió»."], ["tareas", "Cierra lo terminado."], ["contabilidad", "Administración registra pagos y gastos."], ["dashboard", "Elige «7 días» y lee los resultados."]],
    comprobar: "Los números del Dashboard coinciden con lo que ocurrió." },
];

export const IA = {
  intro: "ARVEO CRM usa inteligencia artificial en cuatro lugares. Ayuda a trabajar más rápido, pero no sustituye tu criterio.",
  herramientas: [
    ["Markitos", "Contesta preguntas y hace acciones que le pides por escrito.", "Consultar un dato, agregar una nota, mover una etapa.", "Administración"],
    ["Agente en la Bandeja", "Puede contestar mensajes de clientes cuando está encendido y configurado.", "Fuera de horario o con muchas preguntas repetidas.", "Administración lo enciende o apaga por conversación"],
    ["Laboratorio", "Chat de práctica para revisar cómo responde el agente.", "Antes de encenderlo o después de cambiarlo.", "Administración"],
    ["Inteligencia", "Analiza un tema con fuentes públicas.", "Planear campañas y publicaciones.", "Administración"],
  ],
  pedir: [
    ["Sobre quién", "Nombre completo o teléfono."],
    ["Qué", "Un solo verbo: agregar, mover, crear, enviar."],
    ["Detalle", "El texto, la etapa o la propiedad exacta."],
  ],
  ejemplos: [
    ["Dale seguimiento a Laura", "Agregar nota a Laura Muestra: prefiere visitas por la tarde", "Dice qué hacer, a quién y con qué detalle."],
    ["Pasa a Carlos", "Mueve a Carlos Prueba a Visita agendada", "Indica la persona y la etapa exacta."],
    ["Mándale la casa", "Envía la ficha de Casa Jardín Demo a Laura Muestra", "Nombra la propiedad y a quién. Se envía en ese momento."],
    ["¿Cómo vamos?", "¿Cuántos prospectos nuevos tuvimos este mes?", "Pide un dato que se puede comprobar en el Dashboard."],
  ],
  autoriza: ["Mensajes, fichas o cotizaciones que recibirá un cliente.", "Precios, descuentos y condiciones de pago.", "Cambios de etapa que signifiquen cierre o pérdida.", "Respuestas sobre temas legales, fiscales o de crédito."],
  limites: ["Puede equivocarse o entender otra cosa.", "No pide confirmación antes de actuar.", "Solo conoce lo que está registrado en el CRM.", "Si el nombre se repite o no existe, no cambia nada.", "Si el servicio no responde, dirá que no pudo contestar."],
  revision: ["Lee la respuesta completa.", "Compara nombres, montos y fechas con el módulo.", "Quita promesas que la empresa no puede cumplir.", "Pregunta a tu supervisor si dudas."],
};

export const ATENCION = {
  rutina: ["Abre «Esperando respuesta».", "Atiende primero al que lleva más tiempo.", "Lee la conversación anterior.", "Responde, y termina con el siguiente paso.", "Crea la tarea o la cita.", "Al final del día la lista debe quedar vacía."],
  formula: [["Saluda", "Por su nombre."], ["Contesta", "Lo que preguntó, sin rodeos."], ["Pregunta", "Un dato que te ayude a servirle."], ["Propón", "Día, hora o acción concreta."]],
  asesor: "Los asesores hoy no tienen la Bandeja. Escriben desde el teléfono de la ficha o de la cita, que abre WhatsApp, y registran el acuerdo en una nota.",
  casos: [
    { m: "Hola, vi la Casa Jardín Demo. ¿Sigue disponible?", o: ["Sí.", "Hola, Laura. Sí, sigue disponible. ¿Le gustaría visitarla esta semana? Tengo jueves o viernes por la tarde.", "Vea la página."], a: 1, x: "Contesta, usa el nombre y propone el siguiente paso." },
    { m: "Llevo dos días esperando respuesta.", o: ["Estamos muy ocupados.", "Una disculpa por la espera, Jorge. Ya tengo sus opciones: se las envío ahora y le llamo hoy a las 5. ¿Le queda bien?", "¿Quién es usted?"], a: 1, x: "Reconoce la espera, resuelve y da una hora concreta." },
    { m: "¿Me lo dejan en menos?", o: ["Sí, le quito 10%.", "No.", "Permítame consultarlo con el propietario y le confirmo mañana antes de las 12. ¿Qué cantidad tiene en mente?"], a: 2, x: "No promete algo sin autorización y deja una fecha para responder." },
    { m: "¿Aceptan crédito Infonavit?", o: ["Creo que sí.", "Déjeme confirmarlo en la ficha de la propiedad. ¿Ya tiene su precalificación?", "Pregunte en el banco."], a: 1, x: "Verifica en Propiedades antes de asegurar algo." },
  ],
};

export const TRABAJO = {
  conexion: [
    ["Tarea con fecha", "Aparece en el Calendario."],
    ["Tarea con proyecto", "Aparece en el tablero del proyecto."],
    ["Cita", "Vive en el Calendario. No crea tareas ni mueve el Pipeline."],
    ["Etapas del proyecto", "Al completarlas sube el avance."],
    ["Cotización aprobada", "Crea el proyecto sola."],
  ],
  elegir: [["Es con una persona, a una hora", "Calendario"], ["Es un pendiente de un solo paso", "Tareas"], ["Tiene varios pasos o responsables", "Proyectos"], ["Es un cálculo o un plan", "Estrategias"]],
};

/** [nombre, qué muestra, si sube, si baja, qué hacer] */
export const INDICADORES = [
  ["Mensajes sin abrir", "Mensajes que nadie ha leído.", "Se acumula atención.", "El equipo va al día.", "Asigna a alguien a la Bandeja."],
  ["Prospectos nuevos", "Personas registradas en el periodo.", "Llega más gente interesada.", "Menos interés, o no se está registrando.", "Revisa de dónde llegan y la publicidad."],
  ["Tareas sin concluir", "Pendientes abiertos.", "Hay más trabajo del que se cierra.", "Se están terminando pendientes.", "Reparte, cambia fechas o cierra lo hecho."],
  ["Ingresos registrados", "Pagos anotados en Contabilidad. También muestra egresos y neto.", "Entró más dinero.", "Entró menos, o faltan pagos por registrar.", "Compara con Crédito para ver lo que falta cobrar."],
  ["Mensajes por día", "Recibidos, respondidos por el equipo y por el agente de IA.", "Más conversación.", "Menos conversación.", "Si los recibidos superan por mucho a los respondidos, falta atención."],
  ["Clientes esperando respuesta", "Personas que escribieron y nadie contestó.", "Hay gente esperando.", "Se contesta a tiempo.", "Atiende primero la más antigua."],
  ["Primera respuesta", "Cuánto se tarda el equipo en contestar por primera vez.", "Contestamos más lento.", "Contestamos más rápido: es bueno.", "Define turnos de atención."],
  ["Prospecto a cita", "De cada 100 prospectos, cuántos llegan a cita.", "El seguimiento funciona.", "Se pierden antes de la visita.", "Llama el mismo día y propone fecha."],
  ["Cartera vencida", "Dinero que ya debieron pagarte.", "Hay más atrasos.", "Se está cobrando.", "Abre Contabilidad, pestaña Crédito, y llama."],
  ["Comparativo por asesor", "Leads activos, prospectos nuevos, citas y cierres de cada persona.", "Más actividad.", "Menos actividad o falta de registro.", "Úsalo para apoyar, con el mismo periodo para todos."],
];

export const PERFILES = [
  { id: "asesor", nombre: "Asesor", sistema: "Miembro", lema: "Atiende a sus clientes y da seguimiento.",
    modulos: ["dashboard", "pipeline", "prospectos", "clientes", "calendario", "cotizador", "propiedades", "volantes", "tareas", "proyectos", "estrategias", "expedientes", "contratos", "ajustes"],
    ve: "Sus prospectos, clientes, citas, tareas y cotizaciones. Todas las propiedades.",
    hace: ["Registrar y dar seguimiento a sus prospectos.", "Agendar, cotizar y mover sus tarjetas.", "Editar las propiedades que tiene asignadas."],
    nohace: ["Ver dinero del negocio, deudas o ganancia de un expediente.", "Usar Bandeja, Alianzas, Markitos, Laboratorio e Inteligencia.", "Crear cuentas o cambiar ajustes de la empresa.", "Importar o exportar listas."],
    dia: ["Dashboard y Tareas: qué toca hoy.", "Calendario: confirmar citas.", "Pipeline: mover lo que avanzó.", "Notas y tareas nuevas antes de irse."] },
  { id: "admin", nombre: "Administración", sistema: "Administrador", lema: "Organiza al equipo, atiende la Bandeja y cuida el dinero.",
    modulos: "todos",
    ve: "La información de todo el equipo, los mensajes y las finanzas.",
    hace: ["Repartir conversaciones y prospectos.", "Registrar pagos y gastos.", "Crear cuentas, nombrar administradores y dar de baja.", "Usar Markitos, Laboratorio e Inteligencia."],
    nohace: ["Quitarle el cargo a otro administrador: eso lo hace el propietario.", "Cambiar conexiones técnicas ni qué módulos se muestran."],
    dia: ["Bandeja: «Esperando respuesta» en cero.", "Dashboard: qué necesita atención.", "Contabilidad: cobros vencidos.", "Tareas vencidas del equipo."] },
  { id: "dueno", nombre: "Dirección", sistema: "Propietario", lema: "Decide, revisa resultados y define quién ve qué.",
    modulos: "todos",
    ve: "Todo.",
    hace: ["Todo lo de administración.", "Quitar el cargo a un administrador.", "Decidir qué módulos se muestran y a quién.", "Configurar conexiones y el agente de IA."],
    nohace: ["Cambiar su propio rol.", "Compartir su cuenta: si pierde su contraseña, recuperarla es más difícil."],
    dia: ["Dashboard semanal con el mismo periodo.", "Contabilidad: resultado del mes.", "Revisión de permisos cuando alguien entra o sale."] },
];

export const OCULTOS = [
  ["Agente IA", "La configuración del agente automático."], ["Segmentos", "Grupos de contactos."], ["Insumos", "Control de materiales."], ["Sucursales", "Varias oficinas."], ["Envíos masivos", "Mensajes a muchas personas."], ["Automatización", "Reglas automáticas."],
];

export const GLOSARIO = [
  ["Asesor", "Persona que atiende clientes. En el sistema aparece como «Miembro»."],
  ["Bandeja", "Lugar donde llegan los mensajes."],
  ["Borrador", "Algo guardado que todavía no está terminado o enviado."],
  ["Canal", "Medio por el que escribe la persona, como WhatsApp."],
  ["Cartera vencida", "Pagos que ya debieron hacerse y no se han recibido."],
  ["Cita", "Encuentro con una persona en día y hora definidos."],
  ["Cliente", "Persona que ya contrató."],
  ["Contacto", "Cualquier persona registrada: prospecto o cliente."],
  ["Conversión", "Pasar de interesado a la siguiente meta, por ejemplo de prospecto a cliente."],
  ["Corretaje", "Trabajo de promover una propiedad para venderla o rentarla a cambio de una comisión."],
  ["Cotización", "Documento con precios y condiciones."],
  ["Crédito", "En Contabilidad: dinero que tus clientes te deben."],
  ["CRM", "Sistema para administrar la relación con los clientes."],
  ["Cuenta por cobrar", "Un cobro pendiente registrado."],
  ["Deudas", "Dinero que el negocio debe a otros."],
  ["Egresos", "Dinero que salió."],
  ["Etapa", "Paso del proceso en el que está una persona."],
  ["Exclusiva", "Acuerdo en el que solo la empresa promueve la propiedad. También es un tipo de contacto."],
  ["Expediente", "Carpeta con los documentos de una operación."],
  ["Ficha", "Pantalla con los datos de una persona o propiedad."],
  ["Folio", "Número que identifica un documento, como COT-0001."],
  ["IVA", "Impuesto que se suma al precio. El sistema propone 16%."],
  ["Kanban", "Tablero de columnas con tarjetas que se mueven."],
  ["Lead", "Persona interesada. Es lo mismo que prospecto."],
  ["Neto", "Lo que queda: ingresos menos egresos."],
  ["Origen", "De dónde llegó la persona: anuncio, recomendación, sitio web."],
  ["Pipeline", "Tablero con las etapas de cada oportunidad."],
  ["Plantilla", "Mensaje aprobado por WhatsApp que se puede enviar fuera de las 24 horas."],
  ["Prospecto", "Persona interesada que todavía no contrata."],
  ["Rol", "Perfil que decide qué puede ver y hacer cada persona."],
  ["Sandbox", "Espacio de prueba. Nada sale a clientes."],
  ["Volante", "Hoja publicitaria pequeña."],
];

export const AYUDA = [
  ["No puedo entrar", "Revisa mayúsculas y espacios en el correo. Tras diez intentos espera diez minutos. Si no recuerdas la contraseña, pide una temporal a tu administrador."],
  ["No veo un módulo que otra persona sí ve", "Depende de tu perfil. Si lo necesitas para tu trabajo, pídelo a tu administrador."],
  ["Dice «no disponible para tu rol»", "No es una falla. Esa pantalla es de administración."],
  ["No encuentro a una persona", "Usa el buscador de arriba con su teléfono. Revisa Prospectos y Clientes. Si eres asesor, quizá está asignada a otra persona."],
  ["No me deja guardar", "Busca el campo que falta: la pantalla te lo indica. El teléfono necesita el 52."],
  ["No me deja escribirle por WhatsApp", "Pasaron más de 24 horas desde su último mensaje. Se necesita una plantilla aprobada."],
  ["La pantalla se quedó cargando", "Revisa tu internet y vuelve a cargar la página. Lo que ya habías guardado sigue ahí."],
  ["Me equivoqué en un dato", "Ábrelo y usa el lápiz o «Editar». Si borraste algo importante, avisa de inmediato a administración."],
  ["El sistema cerró mi sesión", "Puede que alguien cambiara tu contraseña o tu cuenta. Pregunta a tu administrador."],
  ["¿Cuándo pido ayuda a mi supervisor?", "Antes de borrar, aprobar, ofrecer descuentos o enviar un contrato. También si ves datos de clientes que no te corresponden."],
];

/** Reglas que no se rompen. */
export const REGLAS = ["No compartas tu cuenta ni tu contraseña.", "No practiques con clientes reales.", "No borres sin preguntar: archiva.", "No prometas precios ni condiciones sin autorización.", "Revisa lo que escribe la inteligencia artificial.", "Lo que no está en el CRM, no pasó."];

/** Ejercicios sobre la pantalla: hay que tocar el número correcto. [captura, consigna, marca correcta (desde 1), explicación] */
export const SIMULACIONES = [
  ["principal", "Quieres encontrar a una persona por su teléfono. ¿Dónde tocas?", 2, "El buscador encuentra personas, propiedades y cotizaciones desde cualquier módulo."],
  ["prospectos", "Llama alguien nuevo. ¿Dónde lo registras?", 1, "«Nuevo prospecto» abre el formulario."],
  ["pipeline", "Quieres ver las oportunidades de Renta. ¿Qué tocas?", 1, "El selector de arriba cambia de tablero."],
  ["bandeja", "Quieres ver solo los mensajes que nadie ha leído.", 1, "Los filtros reducen la lista."],
  ["cita_detalle", "El cliente pide cambiar la hora de su visita.", 1, "El lápiz junto a la fecha permite reagendar."],
  ["cotizador", "El cliente aceptó el precio. ¿Qué tocas?", 4, "«Aprobar» registra la aceptación y crea el proyecto y la cuenta por cobrar."],
  ["tarea_nueva", "Quieres que la tarea aparezca en el Calendario. ¿Qué dato no puede faltar?", 4, "Sin fecha límite no aparece en el Calendario."],
  ["contabilidad", "Pagaste la impresión de volantes.", 3, "Es dinero que salió: «Registrar Gasto»."],
];

/** Casos que se ordenan: los pasos están en el orden correcto y la página los mezcla. */
export const ORDENAR = [
  ["Ordena: atender un mensaje nuevo", ["Leer la conversación anterior", "Responder y proponer el siguiente paso", "Asignar a un asesor", "Crear la tarea con fecha"]],
  ["Ordena: de precio a cobro", ["Crear la cotización", "Revisar el PDF", "Enviarla al cliente", "Aprobarla cuando acepte", "Registrar el pago"]],
  ["Ordena: baja de un asesor", ["Reasignar sus clientes y tareas", "Abrir Ajustes, Roles y Permisos", "Tocar «Eliminar» y confirmar", "Comprobar que ya no aparece en Miembros"]],
];

/** Evaluación final. Se aprueba con 80%. Las marcadas «admin» no se le hacen a un asesor. */
export const FINAL = [
  ["¿Qué es lo primero que haces cuando llama alguien nuevo?", ["Crear una cotización", "Buscar su teléfono y, si no existe, registrarlo en Prospectos", "Anotarlo en una hoja"], 1, "Buscar primero evita duplicados.", "Conocimientos generales"],
  ["¿Qué diferencia hay entre prospecto y cliente?", ["El cliente ya contrató", "El prospecto no tiene teléfono", "Ninguna"], 0, "Al contratar, la persona pasa a Clientes.", "Conocimientos generales"],
  ["¿Para qué sirve el buscador de arriba?", ["Para buscar en internet", "Para encontrar personas, propiedades y cotizaciones", "Para cambiar de contraseña"], 1, "Funciona desde cualquier módulo.", "Conocimientos generales"],
  ["Una compañera olvidó su contraseña y pide usar tu cuenta. ¿Qué haces?", ["Se la presto", "Le digo que pida una temporal a administración", "Creo otra cuenta para las dos"], 1, "Las cuentas no se comparten.", "Conocimientos generales"],
  ["¿Dónde se ve en qué paso va cada oportunidad?", ["Pipeline", "Volantes", "Ajustes"], 0, "Cada columna es un paso.", "Módulos"],
  ["¿Dónde guardas el PDF de una escritura?", ["Expedientes", "Estrategias", "Bandeja"], 0, "Expedientes ordena los documentos de cada operación.", "Módulos"],
  ["¿Dónde ves lo que los clientes te deben?", ["Contabilidad, pestaña Deudas", "Contabilidad, pestaña Crédito", "Cotizador"], 1, "Crédito es lo que te deben; Deudas es lo que tú debes.", "Módulos", "admin"],
  ["¿Qué muestra el Dashboard de un asesor?", ["Los números de todos", "Solo los suyos", "La nómina"], 1, "Cada asesor ve sus propias métricas.", "Módulos"],
  ["¿Dónde pruebas cómo contesta el agente sin que un cliente lo vea?", ["Bandeja", "Laboratorio", "Calendario"], 1, "El Laboratorio es un espacio de prueba.", "Módulos", "admin"],
  ["¿Qué necesita una tarea para verse en el Calendario?", ["Una foto", "Fecha límite", "Un proyecto"], 1, "La fecha la coloca en su día.", "Módulos"],
  ["Apruebas una cotización. ¿Qué crea el sistema?", ["Un volante", "Un proyecto y una cuenta por cobrar", "Un usuario"], 1, "Por eso solo se aprueba con la aceptación del cliente.", "Procesos"],
  ["Mueves a una persona a cierre ganado. ¿Dónde la encuentras después?", ["En Clientes", "En Alianzas", "En Volantes"], 0, "La oportunidad ganada la convierte en cliente.", "Procesos"],
  ["Agendaste una visita. ¿Qué te falta hacer en Pipeline?", ["Nada, se mueve sola", "Mover la tarjeta a la etapa de visita", "Borrar la tarjeta"], 1, "La cita no cambia la etapa.", "Procesos"],
  ["Un proyecto sigue en 0% aunque hay tareas concluidas. ¿Por qué?", ["El avance se calcula con las etapas completadas", "Falta pagar", "Hay que esperar un día"], 0, "Agrega etapas y complétalas.", "Procesos"],
  ["Caso: un cliente escribió hace 30 horas y no le contestaron. Quieres escribirle por WhatsApp.", ["Le mando un texto libre", "Uso una plantilla aprobada", "Lo registro otra vez"], 1, "El texto libre solo se permite 24 horas después de su último mensaje.", "Casos prácticos"],
  ["Caso: Markitos responde que hay varias personas con ese nombre.", ["Repito con el nombre completo o el teléfono", "Asumo que eligió bien", "Borro a las demás"], 0, "Cuando hay duda no cambia nada.", "Casos prácticos", "admin"],
  ["Caso: un interesado pide 10% de descuento y no tienes autorización.", ["Se lo doy", "Le digo que lo consulto y le doy hora para responder", "Dejo de contestar"], 1, "No prometas sin autorización.", "Casos prácticos"],
  ["Caso: el contrato descargado dice [PENDIENTE: RFC DEL COMPRADOR].", ["Lo entrego así", "Completo el dato y lo descargo de nuevo", "Lo borro"], 1, "Esa marca indica un dato faltante.", "Casos prácticos"],
  ["Caso: un cliente no llegó a su cita.", ["La borro", "Marco «No asistió» y creo una tarea para llamarle", "La dejo como agendada"], 1, "Queda historial y siguiente paso.", "Casos prácticos"],
  ["Caso: eres asesor y te piden la ganancia de una operación.", ["La busco en Expedientes", "Explico que la ve administración y canalizo la pregunta", "La calculo y la envío"], 1, "El balance es solo para administración.", "Casos prácticos"],
];

export const LIMITACIONES = [
  "Las pantallas son de la versión de ARVEO CRM del 24 de diciembre de 2026. Si cambia el diseño, las capturas se vuelven a tomar con un comando.",
  "Las capturas vienen de una copia de práctica con datos inventados. Los nombres de algunas etapas pueden ser distintos en tu sistema.",
  "No se tomó captura de una respuesta escrita por inteligencia artificial: en la copia de práctica ese servicio no está conectado. La nota agregada con Markitos sí es real.",
  "No se enseñan los módulos que hoy están ocultos.",
];
