# Pendientes y bloqueos de verificación

Este archivo distingue trabajo pendiente real de checklists históricos o plantillas.

## Estado de validación del entorno actual

- Node y pnpm vía Corepack están disponibles; `db:guard`, `typecheck`, `lint`,
  la suite unitaria y `build` se ejecutaron en el worktree actual.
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
