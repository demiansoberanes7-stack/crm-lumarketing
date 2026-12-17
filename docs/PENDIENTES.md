# Pendientes y bloqueos de verificación

Este archivo distingue trabajo pendiente real de checklists históricos o plantillas.

## Estado de validación del entorno actual

- Node 24.22.3 y pnpm 11.5.0 vía Corepack están disponibles. En la revisión del
  flujo de proyectos/PDFs pasaron `db:guard`, `typecheck`, `lint` y `build`; las
  272 suites / 2369 pruebas pasan con `vitest run --maxWorkers=4`. Tras el trabajo
  de arquitectura el conjunto creció a 284 suites / 2437 pruebas. `pnpm test`
  sin límite de workers mostró timeouts intermitentes en pruebas de IA/cotizador;
  las mismas pruebas afectadas pasan al ejecutarse aisladamente y el conjunto
  completo pasa con cuatro workers.
- La instancia local `http://localhost:3101` usa el servicio `postgres` y el
  volumen `e2e_postgres_data` definidos en `docker-compose.test.yml`; `/api/health`
  respondió 200. No es producción.
- `scripts/e2e-projects-tasks.mjs` pasó las verificaciones de proyectos, tareas,
  expedientes y PDF (incluidos encabezado, avance, IDs y logo) hasta la limpieza
  final, donde falló la creación de una nota de contacto. No se considera una
  ejecución E2E completa. El trabajo posterior tocó notas de contacto, así que
  debe re-ejecutarse antes de cerrar o descartar la falla (`specs/025`).
  Reintento posterior: el guard rechazó la ejecución porque `DATABASE_URL` no
  apunta a la base aislada `zorro_test`; no se tocó ninguna base.
- Docker Desktop está disponible. El plugin 2.6.1 se instaló y activó en una
  instancia temporal WordPress/PHP 8.3 + MariaDB 11; la prueba multiinstancia
  contra dos organizaciones de CRM permanece pendiente.

## Pendientes históricos justificados

- **SPEC-023 — Publicación y comprobación autenticada en producción:** requiere
  acceso operativo a la instancia desplegada y credenciales del dueño; no se
  puede cerrar desde este repositorio.
- **Lumark Connect — prueba multiinstancia:** requiere dos organizaciones CRM y
  dos sitios WordPress aislados para validar permisos y datos sin cruces.
- **Analítica — checklist de `docs/prompt-maestro-analitica.md`:** contiene
  criterios de auditoría y validación contra fuentes externas, no tareas de este
  encargo. Permanecen abiertos hasta que se decida y conecte cada fuente.
- **`docs/getting-started.md` y `.specify/templates/*`:** son plantillas de
  arranque, no checklists del producto instalado; no se modifican para aparentar
  que un proyecto nuevo ya fue inicializado.
- **Deuda técnica documentada:** los hallazgos de `docs/deuda-tecnica.md` que no
  corresponden a B1-B13 siguen abiertos y no se inventa una solución fuera del
  alcance solicitado.

## Decisiones pendientes del dueño

- D1: proveedor de transcripción. Se usará el adaptador compatible con ambos y
  apagado por defecto mientras no haya elección explícita.
- D2: alcance del rol `member`. Se aplicará el valor por defecto indicado en el
  encargo: solo registros asignados en expedientes, contactos y conversaciones.
- D3: borrado de cotización aceptada. Se aplicará el valor por defecto: bloquear
  con 409 si existen proyecto u orden vinculados.
- D4: mensaje después de mover etapa por palabra clave. Se aplicará el valor por
  defecto: movimiento silencioso.
