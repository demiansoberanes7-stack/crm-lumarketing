# Arquitectura de almacenamiento

- **Entrega** (`src/server/files/serve.ts`): lee en trozos de 256 KB al ritmo del cliente, con rangos, `ETag` y `304`.
- **Versiones** (`src/server/files/variants.ts`): se crean la primera vez que se piden, en `<negocio>/derived/<medida>/`. Dos a la vez como máximo y una sola por archivo aunque la pidan muchos. Se pueden borrar todas: se rehacen.
- **Registro** (`src/server/files/registry.ts`, tabla `stored_file`): recorre el disco cada 6 h. Anota SHA-256, tamaño, medidas, dueño, tipo, estado y si algún registro usa el archivo. Solo lee completo lo nuevo o cambiado. Cubre también lo subido antes.
- **Transferencias** (`file_transfer_daily`): cuentas por día y negocio, sin personas. Se guardan cada minuto.
- **Repetidos**: con el botón «Unir repetidos», las copias idénticas **del mismo negocio** pasan a ser enlaces duros. Cada registro conserva su ruta y borrar una no toca a las demás. Los bytes se comparan de nuevo antes de unir. Entre negocios no se comparte nada.

## Decisiones

- **Sin AVIF:** comprimir cuesta varias veces más CPU que WebP en un servidor compartido.
- **Sin conversión de video ni audio:** exige `ffmpeg` y CPU que el hosting no garantiza. La reproducción por rangos ya evita bajar el archivo entero.
- **Sin cargas reanudables:** los topes son 10 a 20 MB; hay avance, cancelación y reintento.
- **Expedientes sigue aceptando solo PDF:** es una regla del producto, cubierta por pruebas.
- **Sin antivirus:** no hay motor en el hosting. Se valida el contenido real, no el nombre, y lo desconocido se baja como archivo opaco.

## Reglas

Nunca se escribe sobre un original. Nada borra originales automáticamente: los que nadie usa solo se cuentan.
