# Tareas — Autorización base por rol

- [x] T001 Registrar alcance y reglas de autorización derivadas de contratos ratificados.
- [x] T002 Implementar normalización de `owner/admin/member` a roles Lumark con rechazo de desconocidos.
- [x] T003 Implementar política inicial para visibilidad/edición de propiedad por asesor con denegación por defecto.
- [x] T004 Cubrir la política con pruebas unitarias.
- [x] T005 Verificar typecheck, lint y suite unitaria completa.

## Resultado

- `pnpm typecheck`: pasa.
- `pnpm lint`: pasa con 5 avisos de `<img>` en el frontend de propiedades/mensajería.
- `pnpm test` en la verificación actual: 186 archivos / 1763 pruebas pasan.
