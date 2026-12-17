# Tareas

- [x] `src/lib/credentials/vault.ts` con sellado, apertura tolerante y serialización JSON.
- [x] `secretLast4`, `maskSecret` y `publicSecretSummary` como única superficie pública.
- [x] `PATCH /api/settings/integrations` sin devolver secretos completos.
- [x] `docs/architecture/CREDENTIALS.md` con procedimiento de rotación no ejecutado.
- [x] `tests/unit/credentials-vault.test.ts` y gates verdes.
- [x] R-07: registro centralizado de adaptadores por capacidad (`src/lib/integrations/registry.ts`).
- [x] R-08: firma, allowlist, reintentos y diagnóstico unificados (`src/lib/integrations/outbound.ts` + dispatcher).
- [ ] Migración controlada de filas legacy y rotación: bloqueada; requiere autorización del dueño y plan de rotación.
