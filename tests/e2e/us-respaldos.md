# E2E — Respaldos externos en Google Drive

Automatizado en `scripts/e2e-backups.mjs` (`pnpm test:e2e:backups`). Usa el Google de mentira de
`/api/dev/drive-mock`, dos bases locales vacías y `pg_dump` en el PATH.

1. Sin conexión, la pantalla dice que no hay respaldos y la API rechaza crear uno.
2. Conectar abre el consentimiento de Google y vuelve con la carpeta y la hoja creadas.
3. Un retorno falsificado no cambia nada, y la API nunca devuelve secretos.
4. La base de producción se rechaza como base de pruebas.
5. Un respaldo manual se cifra, se sube, se verifica por SHA-256 y se anota en Sheets.
6. Se restaura en la base de pruebas: todas las tablas tienen las mismas filas que el original.
7. El ejecutor externo hace el diario una sola vez al día.
8. Con el permiso retirado, el fallo pide reconectar, el ejecutor termina en rojo sin filtrar
   detalles y no insiste de inmediato. Reconectar reutiliza la misma carpeta.
