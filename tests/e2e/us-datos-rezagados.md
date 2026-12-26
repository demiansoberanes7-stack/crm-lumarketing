# E2E — Datos borrados que siguen guardados

Automatizado en `scripts/e2e-data-leftovers.mjs` (`pnpm test:e2e:data-leftovers`). Necesita una
base de pruebas vacía y `MEDIA_DIR` compartido entre la app y el guion. La pantalla es
Ajustes → Rendimiento y recursos, y también aparece en Ajustes → Limpieza de Datos.

1. No hace falta un respaldo externo: ya estaban eliminados y queda una copia cifrada por 7 días.
2. Solo aparece lo eliminado o archivado del negocio activo; lo que tiene cobros sale «En uso».
3. Un lote con algo vigente, en uso o de otro negocio se rechaza entero, sin borrar nada.
4. Borrar un prospecto pasa por tres avisos, el último escribiendo BORRAR; se van su chat, adjuntos y
   documentos, y queda una copia cifrada descargable y un registro en la bitácora.
5. Una propiedad retirada se borra con sus fotos, salvo la que todavía usa una cotización.
6. Un proyecto archivado se lleva sus tareas y no toca las sueltas.
7. Los archivos sin dueño se limpian aunque alguno ya falte en el disco.
8. Quien no es propietario de la instancia recibe 403.
9. «Limpiar todo» pasa por los mismos tres avisos, vacía cada sección y respeta lo vigente.
