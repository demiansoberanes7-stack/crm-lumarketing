# Respaldos en Google Drive

Copia diaria y cifrada de toda la base de datos en el Google Drive de quien opera la
instancia, con un registro en Google Sheets. Se administra en **Ajustes → Rendimiento →
Respaldos externos** (`/settings/performance`).

| Incluye | No incluye |
|---|---|
| Todas las tablas de los esquemas `public` y `drizzle`: contactos, conversaciones, ventas y configuración de todos los negocios | Fotos y archivos (`MEDIA_DIR`), el código y las variables de entorno |

**Guarda `ENCRYPTION_KEY` fuera del servidor.** Las copias se cifran con ella (AES-256-GCM).
Si se pierde, no se pueden abrir.

## 1. Conectar Google

1. En [Google Cloud](https://console.cloud.google.com/) crea un proyecto y habilita **Google
   Drive API** y **Google Sheets API**.
2. Configura la pantalla de consentimiento y pásala a **En producción**. En modo de prueba
   Google vence el permiso a los siete días y los respaldos se detendrían.
3. Crea un ID de cliente OAuth de tipo **Aplicación web** con esta URI de redirección:
   `https://TU-DOMINIO/api/admin/backups/oauth/callback`. La pantalla muestra la tuya.
4. Pega el ID y el secreto en Respaldos externos y pulsa **Conectar con Google**.

El CRM crea la carpeta «Respaldos del CRM» y la hoja «Registro de respaldos del CRM». Usa
solo el permiso `drive.file`: no puede ver nada más de ese Drive.

## 2. Quién hace la copia

La copia necesita `pg_dump` de una versión igual o mayor que la del servidor PostgreSQL.

- **Docker:** la imagen ya lo trae. No hay que hacer nada más.
- **Hosting sin `pg_dump`** (la pantalla lo avisa) **o que duerme el proceso:** usa el flujo
  «Respaldo diario» de GitHub. En el repositorio, en *Settings → Secrets and variables →
  Actions*, crea los secretos `BACKUP_DATABASE_URL` y `BACKUP_ENCRYPTION_KEY` (la misma
  `ENCRYPTION_KEY` del CRM) y la variable `BACKUP_RUNNER` con el valor `on`. En Supabase usa la
  URL del *pooler*, porque la dirección directa solo responde por IPv6.

Con el flujo de GitHub, un fallo termina en rojo y GitHub avisa por correo. El motivo se lee en
la pantalla del CRM, no en los registros, que son públicos si el repositorio lo es. GitHub apaga
los horarios de un repositorio público tras 60 días sin actividad.

Quien pueda escribir en el repositorio puede usar esos secretos. Limita ese acceso.

## 3. Ensayar una recuperación

Una copia que nunca se ha restaurado no es un respaldo comprobado. Guarda la URL de una base
**vacía y aislada** en Ajustes y pulsa **Ensayar recuperación** en el historial. El ensayo
reemplaza todo lo que haya en ella. El CRM rechaza la de producción.

El ensayo deja datos reales en esa base: vacíala al terminar.

## 4. Recuperar producción

El CRM nunca restaura sobre producción. Ante una pérdida:

1. Crea una base nueva y ensaya ahí la última copia verificada. Si el CRM ya no abre, levántalo
   en local con la misma `ENCRYPTION_KEY`.
2. Revisa los datos.
3. Cambia `DATABASE_URL` en el hosting para que apunte a la base nueva y reinicia.

## Límites conocidos

- Se puede perder hasta un día de cambios, lo que pase entre dos copias.
- Con el diario fallando, se reintenta cada seis horas.
