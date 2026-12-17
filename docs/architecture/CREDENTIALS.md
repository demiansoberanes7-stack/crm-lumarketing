# Credenciales — almacenamiento seguro y rotación

> **Estado:** mecanismo consolidado en código; **ninguna rotación ejecutada y ninguna credencial activa reemplazada** por esta sesión. La rotación requiere autorización explícita operación por operación.

## Auditoría (estado al inspeccionar)

- **Cifrado en reposo:** AES-256-GCM en `src/lib/crypto/index.ts` (`encryptSecret`/`decryptSecret`, IV aleatorio de 12 bytes, tag de autenticación e `ENCRYPTION_KEY` de 32 bytes en base64 validada por `getEnv()`). Los secretos se guardan como triples `cipher/iv/tag` o como `enc:v1:` (`sealSecret`/`unsealSecret`).
- **Almacenes por proveedor:** Meta/WhatsApp, Instagram, Messenger, TikTok, Zernio, WAHA, Google Calendar/Zoom, Google Business, Mercado Libre, atribución CAPI, IA, inteligencia, correo (SMTP/IMAP) y webhooks usan el mismo esquema. La mayoría expone a la UI solo `tokenLast4`/`secretLast4` o banderas `configured/hasSecret`.
- **Legado en claro:** `integration.credentials` y `data_cleanup_backup.records` conservan JSON en claro por compatibilidad con filas anteriores a las migraciones de cifrado; las escrituras nuevas van cifradas y la limpieza vuelve a sellar backups legacy al leerlos. No se ejecutó ninguna conversión de datos en esta sesión.
- **Exposición corregida:** `PATCH /api/settings/integrations` devolvía el `webhookSecret` completo descifrado; ahora devuelve solo un resumen público (`configured`, enmascarado y últimos 4). Las credenciales de emisión (`POST`/`PUT` de Lumark Connect) siguen mostrándose **una sola vez** al owner que las crea, porque sin copia no se puede configurar el sitio externo; el resto de lecturas solo devuelve resúmenes.
- **Logs:** las búsquedas por `console.*` con token/secret/password/apiKey solo arrojaron mensajes sin valores (colisión de token WAHA, revocación Google). No se encontró registro de valores completos en los grep realizados; las rutas centralizan errores con `apiError` y diagnóstico redactado.

## Mecanismo consolidado (`src/lib/credentials/vault.ts`)

- `sealSecretValue` / `openSecretValue`: cifrado/descifrado AES-256-GCM.
- `openSecretOrNull`: lectura tolerante (ilegible → `null`), para no tumbar lecturas por una fila corrupta.
- `sealCredentialsJson` / `openCredentialsJson`: objetos de credenciales serializados.
- `secretLast4`, `maskSecret`, `publicSecretSummary`: resumen seguro para cliente/logs (`••••1234`, `configured`, `last4`). Los helpers previos `tokenLast4`/`secretLast4` delegan en este servicio conservando sus exportaciones.
- Regla operativa: el valor completo solo existe en servidor (memoria de la petición y columna cifrada); cualquier respuesta debe usar el resumen público. Excepción documentada: emisión inicial de una credencial nueva a un owner autenticado.

## Procedimiento de rotación (sin ejecutar)

1. **Autorización:** confirmar por escrito qué credencial se rota, la ventana de cambio y el responsable. No rotar credenciales activas sin esta confirmación.
2. **Generar en el proveedor:** crear el secreto nuevo en el panel del proveedor (Meta/Zernio/Google/Zoom/Mercado Libre/correo/inteligencia). No reutilizar valores de otros entornos.
3. **Guardar:** introducir el secreto nuevo por la pantalla de Configuración correspondiente (owner). El servidor lo cifra con `sealSecretValue`/`sealCredentialsJson`; la UI solo muestra el resumen enmascarado.
4. **Verificar:** usar la acción «Probar conexión» del módulo; confirmar estado `connected` y que la respuesta no contiene el valor completo.
5. **Aparejar en el proveedor:** actualizar el secreto coincidente en el sistema externo (webhook de WordPress, WAHA, etc.) dentro de la misma ventana.
6. **Revocar el anterior:** revocar/borrar el secreto viejo en el proveedor solo después de verificar el nuevo. Para Lumark Connect, usar «Revocar» antes de «Eliminar»; para webhooks salientes, dejar `secret` vacío o pegar el nuevo y probar la entrega.
7. **Evidencia:** registrar fecha, proveedor, resumen enmascarado (últimos 4) y resultado de la prueba; nunca pegar el valor completo en tickets, logs ni documentos.
8. **Si algo falla:** restaurar el resumen anterior desde el proveedor (el secreto viejo solo sirve si no fue revocado) y repetir la verificación; no compartir el secreto por canales inseguros.

## Qué no hace esta sesión

- No rota, genera, reemplaza ni borra ninguna credencial activa.
- No migra filas legadas ni convierte columnas en claro.
- No cambia `ENCRYPTION_KEY` (rotarla exigiría re-cifrar todas las columnas `*/cipher/iv/tag` y requiere un plan de migración propio).
