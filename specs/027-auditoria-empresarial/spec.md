# Auditoría empresarial

> Especificación **escrita a posteriori** (2026-12-15): documenta código ya implementado; no fue diseño previo.
> Iniciativa: R-10 (parcial). Predecesora lógica de la auditoría IA/MCP unificada.

## Alcance

Registrar eventos de negocio relevantes en una tabla propia, con metadatos saneados y consulta restringida a owner/admin. No unifica aún la auditoría de acciones in-process de IA con la de MCP.

## Criterios de aceptación

- `business_audit_log` declarado en `schema.ts`, migración `0134_business_audit_log.sql` con entrada única en el journal y `db:guard` verde; la migración no se aplicó a una BD real en esta sesión.
- `recordAuditEvent` elimina contraseñas, tokens, secretos, correos y credenciales de `metadata`; conserva `changedFields` sin incluir notas.
- Eventos `contact.created`, `contact.updated`, `contact.deleted`, `lead.stage_changed` y altas/bajas de permisos de equipo quedan registrados con `organizationId`, actor y correlation ID cuando existe.
- `GET /api/settings/audit` responde 403 para roles sin permiso y conserva el sobre `{ events, nextCursor }`.
- Pruebas unitarias de servicio, integraciones y ruta; gates completos.

## Fuera de alcance

- Auditoría unificada de IA y MCP con un solo esquema (resto de R-10 / R-09).
- Verificación de despliegue en producción (SPEC-023).

## Evidencia

`src/server/audit/service.ts`, `src/app/api/settings/audit/route.ts`, `drizzle/0134_business_audit_log.sql`, `tests/unit/audit-*.test.ts`.
