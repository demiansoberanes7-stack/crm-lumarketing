# Pendientes y bloqueos de verificación

Este archivo distingue trabajo pendiente real de checklists históricos o plantillas.

## Bloqueos de este entorno

- **GATE-001 — Toolchain local ausente (bloqueado):** no están disponibles `node`,
  `pnpm` ni `corepack`; el daemon de Docker tampoco está activo. Por eso no es
  posible ejecutar `db:guard`, `typecheck`, `lint`, `test`, `build` ni E2E en este
  host. No se declara la línea base verde sin esas ejecuciones.

## Pendientes históricos justificados

- **SPEC-023 — Publicación y comprobación autenticada en producción:** requiere
  acceso operativo a la instancia desplegada y credenciales del dueño; no se
  puede cerrar desde este repositorio.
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
