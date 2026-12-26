# Diagnóstico para la evolución del CRM

Revisado en el código el 26 de diciembre de 2026. Fase 1 de los dos planes: el
integral (sección 1) y el de inteligencia artificial (sección 2).

## 1. Plan integral

| Área | Ya existe | Falta | Estado |
|---|---|---|---|
| Registro de actividad | Bitácoras sueltas: acciones de asistentes, de quien opera la instancia y de conexiones | Una sola, con pantalla, valor anterior y nuevo | **Hecho en esta propuesta** |
| Sesiones | Cambiar la contraseña cierra las demás | Verlas, cerrarlas, avisar de un equipo nuevo | **Hecho en esta propuesta** |
| Exportar | Contactos, inventario, hojas y PDF de cada documento | Un solo lugar, elegir campos, historial | Parcial |
| Reportes programados | Cola de tareas, envío de correos y PDF de balance | Programarlos y ver qué se envió | No existe |
| Proyectos | Plantillas, etapas, tareas, partidas, responsables, PDF; la cotización aceptada crea el proyecto sin duplicarlo | Subtareas, dependencias, horas, gastos por proyecto, entrega y encuesta | Parcial |
| Calendario | Día, semana, mes y lista, con tareas y Google Calendar | Colores y filtro por proyecto | Parcial |
| Salud del cliente | Tareas, cobros, conversaciones y cotizaciones, que son sus datos de origen | El cálculo, su historial y las alertas. No hay ninguna fuente de satisfacción | No existe |
| Marketing | Campañas, Meta Ads, Google Ads, GA4, origen del prospecto, CAC y ROAS | Costo por prospecto, ROI y ventas por campaña en una vista | Parcial |
| Inteligencia SaaS | Varios negocios en una instancia y quién la opera | Planes, suscripciones y cobros: no hay ninguna tabla | No existe |

### Orden

1. Registro de actividad y sesiones.
2. Proyectos: subtareas y dependencias, después horas y gastos, después entrega y encuesta.
3. Salud del cliente. Va después porque usa la encuesta.
4. Marketing: completar lo que hay.
5. Exportar y reportes programados. Comparten el mismo motor.
6. Inteligencia SaaS. Va al final porque antes hay que decidir planes, precios y cómo se cobra.

### Base de datos

Cada paso agrega tablas o columnas; ninguno borra ni cambia lo que hay. El
primero usa `audit_event` (migración 0168).

### Riesgos

- El plan gratuito de la base tiene poco espacio: toda bitácora nueva lleva plazo de borrado.
- Horas y rentabilidad muestran costos: los asesores no deben verlos.
- La salud del cliente engaña si faltan datos. Un factor sin información se deja fuera y se avisa; no cuenta como malo.

## 2. Inteligencia artificial

Hay dos y no comparten permisos. Ambas usan el modelo configurado en el servidor
y una clave por negocio.

| Función actual | Cómo funciona | Estado | Mejora propuesta | Riesgo |
|---|---|---|---|---|
| Copiloto: preguntas | Lee 17 fuentes y arma un texto con lo más reciente | Funciona, con poco alcance: de 8 a 30 registros por fuente | Consultas exactas por periodo, persona y estado, elegidas de una lista cerrada | Medio |
| Copiloto: números | Usa el tablero del negocio | Funciona | Comparar periodos y explicar qué cambió | Bajo |
| Inicio: órdenes | Crea contactos, mueve etapas, agrega notas, envía mensajes, cotiza | Funciona; pregunta si el nombre es dudoso | Agregar tareas, citas y proyectos, con confirmación | Medio |
| Copiloto: memoria | Últimos 40 mensajes de cada plática | Funciona | Resumen de las pláticas largas | Bajo |
| Documentos `.md` | Los carga administración y todos preguntan | Funciona | Ninguna por ahora | — |
| Bandeja: responder | Una acción por turno, validada en el servidor | Funciona | Permitir varias seguras, como anotar y contestar | Medio |
| Bandeja: contexto | Últimos 20 mensajes, base de conocimiento e inventario | Funciona; lo anterior se olvida | Resumen por cliente, con fecha y dentro de su negocio | Medio |
| Bandeja: ventas | Busca inventario, cotiza, agenda, mueve etapas | Funciona | Usar la cotización y la cita ya abiertas; no volver a preguntar lo sabido | Medio |
| Bandeja: pasar a una persona | Si el cliente lo pide o el modelo no puede | Funciona | Detectar urgencia y molestia | Bajo |
| Fallas del proveedor | Reintenta y espera si hay límite | Parcial: un solo modelo | Un segundo modelo de respaldo, opcional | Bajo |
| Consumo | No se guarda | No existe | Guardar tokens, tiempo y error por respuesta | Bajo |
| Calidad | El Laboratorio simula clientes y califica | Funciona | Correrlo antes y después de cada mejora | Bajo |

### Mastra y LangChain.js

No conviene agregarlos ahora. El CRM ya tiene lo que darían: acciones validadas,
cola con reintentos, historial, evaluación y paso a una persona. Mastra pesa unos
48 MB ya instalado y LangChain.js unos 3.5 MB sin contar sus conectores. Ninguno trae inferencia gratis.
Se revisará de nuevo si hacen falta flujos de varios agentes.

### Orden

1. Medir consumo y fallas: sin eso no se puede demostrar una mejora.
2. Copiloto con consultas exactas.
3. Memoria por cliente en la Bandeja.
4. Más acciones en Inicio, con confirmación.
5. Modelo de respaldo.

Cada paso va apagado por defecto y se compara en el Laboratorio. El modelo actual no cambia.
