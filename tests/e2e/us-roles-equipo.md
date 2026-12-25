# Roles y bajas del equipo, y teléfono en la cita

Automatizado en `scripts/e2e-roles-equipo.mjs` (`pnpm test:e2e:roles`).

1. El propietario pulsa «Hacer administrador» en Ajustes → Roles y Permisos. El
   menú de esa persona se actualiza sin recargar.
2. Un administrador nombra a otro, pero no le quita el cargo, no toca al
   propietario ni cambia su propio rol. Un miembro no cambia ningún rol.
3. El propietario pulsa «Quitar administrador» y la persona vuelve a miembro.
   Si el rol cambia dos veces en segundos, el menú queda con el último.
4. Se elimina a alguien que tiene la app abierta: pasa a la pantalla de entrada
   sin tocar nada, su sesión deja de servir y ya no puede entrar.
5. Si el aviso en vivo no le llega, sale al volver a la pestaña o en un minuto.
6. En el Calendario, el detalle de una cita muestra el teléfono del cliente; al
   tocarlo se abre su chat de WhatsApp. Sin cliente no aparece.
