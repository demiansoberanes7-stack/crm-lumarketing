# Publicar, vigilar y regresar a una versión anterior

Unir una propuesta a `main` publica en Hostinger y aplica las migraciones al
arrancar. Esta guía dice qué revisar antes, cómo saber que quedó bien y qué
hacer si no.

## Antes de unir

1. La propuesta tiene las tres revisiones en verde, incluida «base limpia ·
   arranque · recorridos»: aplica las migraciones en una base PostgreSQL vacía,
   arranca la app y recorre entrada, Bandeja, permisos, propiedades y deudas.
2. Si trae una migración (`drizzle/*.sql` nuevo), hay un respaldo del día en
   Ajustes. Regresar el código no deshace los cambios de la base.
3. La migración solo agrega (tablas o columnas con valor por omisión). Borrar o
   renombrar una columna impide regresar: se hace en una publicación posterior,
   cuando ya nadie la use.

## Después de unir

Abre `https://<tu-crm>/api/health` en el navegador donde entraste al CRM como
propietario de la instancia. Debe mostrar:

- `ok: true` y `workers.ok: true`.
- `builtAt` con la hora de esta publicación. `commit` aparece si el servidor
  donde se construye conoce git; si falta, usa `builtAt`. Sin esa sesión la
  dirección solo dice `ok` y `workers`: la versión instalada no es pública.

`workers.stopped` nombra las tareas internas que no arrancaron o llevan
demasiado tiempo calladas (10 minutos los mensajes entrantes, 15 las demás de
ritmo rápido, 60 las que consultan cada varios minutos). Se arreglan reiniciando
la app en Hostinger; si vuelve a pasar, el registro de errores dice la causa.

## Regresar a la versión anterior

Cada publicación deja una etiqueta `publicado-<fecha>-<commit>`.

1. En GitHub, abre la propuesta que causó el problema y pulsa **Revert**. Crea
   una propuesta que deshace esos cambios.
2. Si esa propuesta traía una migración, **conserva** los archivos de `drizzle/`
   (el `.sql` y su entrada en `drizzle/meta/_journal.json`): la base ya la
   aplicó y el orden debe seguir cuadrando.
3. Espera las revisiones en verde y une. Tarda lo mismo que publicar.
4. Comprueba `/api/health` como arriba.

En un servidor con Docker basta volver a la imagen anterior. `migrate.mjs`
conserva en el registro las migraciones más nuevas que no conoce, así que
después se puede volver a subir de versión.

Restaurar un respaldo es el último recurso: pierde todo lo capturado desde
entonces. Ver [respaldos.md](respaldos.md).

## Límite de tiempo por consulta

Al arrancar, el CRM guarda en su usuario de la base un límite de 15 segundos por
consulta (`DB_STATEMENT_TIMEOUT_MS`). Una pantalla que lo pase muestra «La
consulta tardó demasiado» y libera su conexión. Migraciones y borrados masivos
tienen su propio límite.

Revertir el código no quita ese límite, porque vive en la base. Para quitarlo,
pon `DB_STATEMENT_TIMEOUT_MS=0` y reinicia. Las conexiones abiertas conservan el
anterior hasta que se renuevan.

## Aviso cuando algo falla

`.github/workflows/vigilante.yml` pregunta cada 30 minutos desde fuera del
servidor. Está apagado hasta que exista la variable:

1. GitHub → Settings → Secrets and variables → Actions → **Variables** → New.
   Nombre `HEALTH_URL`, valor `https://<tu-crm>/api/health`.
2. Actions → «Vigilante del CRM» → **Run workflow** para probarlo.

Si falla, GitHub manda un correo a quien editó por última vez el horario del
archivo. Para que te llegue a ti, desactiva y vuelve a activar el flujo desde
Actions con tu cuenta, y revisa que en Settings → Notifications → Actions esté
marcado el correo. Avisa en cada corrida mientras el problema siga. GitHub
puede atrasar las corridas programadas, y las apaga si el repositorio pasa 60
días sin cambios: no es una medición de disponibilidad.
