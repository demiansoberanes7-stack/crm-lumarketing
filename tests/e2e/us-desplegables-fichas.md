# Desplegables, notas en la lista del día y fichas en bloques

Automatizado en `scripts/e2e-desplegables-fichas.mjs` (`pnpm test:e2e:desplegables`).

1. En el teléfono, toca **Prioridad** en la ficha de un prospecto: se abre la lista del CRM, con la opción elegida marcada, sin salirse de la pantalla.
2. Elige otra: se guarda y la lista se cierra. Tocar fuera cierra la lista, no la ficha.
3. En la computadora, abre un desplegable con clic o con las flechas; muévete con flechas, Inicio y Fin, teclea la inicial, elige con Enter y cierra con Escape.
4. En Calendario, la lista del día muestra las notas de cada cita en lugar del responsable. Sin notas dice «Sin notas».
5. Abre una cita: arriba el día, la hora y la duración; luego cada dato en su tarjeta, con icono y flecha. Todos se corrigen al tocarlos.
   «Reagendar cita» abre fecha, hora y duración, y mueve la misma cita; si se encima con otra, avisa y no cambia nada.
6. Abre una tarea, un proyecto y un proveedor: mismos bloques, todos los datos de antes, nada se sale de la pantalla.
