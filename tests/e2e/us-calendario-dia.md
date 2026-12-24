# Lista del día en el calendario

Automatizado en `scripts/e2e-calendario-dia.mjs` (`pnpm test:e2e:calendario-dia`, app en localhost con `ALLOW_SIGNUP=true` y `AGENDA=on`).

1. **Ver todo el día**: en Mes, tocar cualquier espacio vacío de la casilla (o «+N más») abre todas las actividades por hora. En Semana y Día la abre el encabezado del día.
2. **Eliminar**: la basurita de cada cita pide confirmación en su renglón y borra solo esa. Las tareas y deudas se ven, pero se borran en su módulo.
3. **Volver**: abrir una cita y cerrarla regresa a la lista del mismo día. «Agregar actividad este día» abre el alta con la fecha puesta.
4. **Camino infeliz**: si el borrado falla, la lista lo dice y conserva la cita.
