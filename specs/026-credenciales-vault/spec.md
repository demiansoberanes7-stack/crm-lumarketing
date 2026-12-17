# Vault de credenciales

> Especificación **escrita a posteriori** (2026-12-15): documenta código ya implementado; no fue diseño previo.
> Iniciativa: R-08 (parcial). Depende de R-07 para el registro de integraciones.

## Alcance

Consolidar cifrado, descifrado tolerante y resúmenes públicos de secretos en un solo servicio, eliminando la exposición del valor completo en respuestas de configuración. No rota ni reemplaza credenciales activas.

## Criterios de aceptación

- `sealSecretValue`, `openSecretValue`, `sealCredentialsJson`, `openCredentialsJson` y `openSecretOrNull` usan AES-256-GCM del repositorio; una fila ilegible degrada a `null` sin tumbar la lectura.
- `secretLast4`, `maskSecret` y `publicSecretSummary` son la única forma de mostrar secretos al cliente/log; los helpers históricos delegan en ellos conservando exportaciones.
- `PATCH /api/settings/integrations` devuelve `configured`, máscara y últimos 4, nunca el `webhookSecret` descifrado.
- La excepción de emisión inicial de Lumark Connect sigue documentada y restringida al owner autenticado.
- No se migran filas legacy ni se cambia `ENCRYPTION_KEY` sin plan y autorización explícita.
- Gates: typecheck, lint, tests, build.

## Fuera de alcance

- Registro centralizado de adaptadores por capacidad (R-07).
- Firma/allowlist/reintentos/diagnóstico unificados (resto de R-08).
- Rotación de secretos y conversión de `integration.credentials` / `data_cleanup_backup.records`.

## Evidencia

`src/lib/credentials/vault.ts`, `src/app/api/settings/integrations/route.ts`, `docs/architecture/CREDENTIALS.md`, `tests/unit/credentials-vault.test.ts`.
