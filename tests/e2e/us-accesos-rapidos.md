# Accesos rápidos al abrir el CRM

Automatizado en `scripts/e2e-accesos-rapidos.mjs` (`pnpm test:e2e:accesos-rapidos`, app en localhost con `ALLOW_SIGNUP=true`).

1. **Cuándo sale**: una vez por pestaña al llegar a Dashboard o Inicio, y de nuevo al iniciar sesión. No al recargar, al cambiar de pantalla ni al entrar con un enlace directo.
2. **Opciones**: agregar a inventario, agregar prospecto y compartir inventario abren la acción que ya existe en su módulo (`?abrir=agregar` o `?abrir=compartir`; el parámetro se quita al usarse).
3. **Permisos**: solo salen los módulos que la cuenta ve. Un asesor comparte el inventario únicamente si la página pública está encendida. Sin opciones, no hay ventana.
4. **Cerrar**: «Ir al CRM», la X, Escape o tocar fuera.
