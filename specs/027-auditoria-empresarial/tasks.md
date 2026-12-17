# Tareas

- [x] `business_audit_log` en esquema, migración `0134` y `db:guard` verde.
- [x] `src/server/audit/service.ts` con saneamiento de metadatos.
- [x] Eventos de contactos, etapa y permisos de equipo instrumentados.
- [x] `GET /api/settings/audit` restringido a owner/admin.
- [x] `tests/unit/audit-service.test.ts`, `audit-integrations.test.ts`, `audit-route.test.ts` y gates verdes.
- [x] Unificar auditoría de IA/MCP (`src/server/audit/unified.ts`; MCP y cola IA instrumentados).
- [ ] Verificación en vivo/SPEC-023: bloqueada; requiere acceso operativo.
