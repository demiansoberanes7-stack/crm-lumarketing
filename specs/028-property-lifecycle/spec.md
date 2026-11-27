# 028 — Transiciones auditadas de publicaciones

**Estado:** aprobado por los estados y reglas de `00-contratos.md` y el modelo inmobiliario ratificado.

## Problema

La publicación inicial de una propiedad queda como borrador, pero aún no hay una operación de servidor para activarla, apartarla o cerrar una venta con historial. Un estado editable directamente desde la UI permitiría saltos inválidos y perdería quién hizo el cambio.

## Reglas

- Cada cambio valida `expectedStatus`, estado actual bloqueado dentro de una transacción y rol administrador.
- Transiciones:
  - `borrador → activa | retirada`
  - `activa → apartada | vendida | retirada`
  - `apartada → activa | vendida | retirada`
  - `retirada → borrador | activa` solo administrador y con motivo.
  - `vendida` y `rentada` terminales.
- `vendida` solo aplica a publicaciones de venta.
- `rentada` responde `contract_required` en este slice; se habilitará cuando contrato y cambio de estado se puedan confirmar atómicamente.
- Volver de `apartada` a `activa` exige motivo. Eventos se insertan junto con el cambio; no se editan desde la API normal.
- Una publicación en otra organización se representa como `404`, igual que una inexistente.
- Si el `expectedStatus` quedó obsoleto, devolver conflicto sin cambiar estado ni insertar evento.

## Ruta

`PATCH /api/publicaciones/:id/estado` recibe `{ expectedStatus, status, reason? }`. Solo acepta acciones de un administrador de la organización. `reason` se guarda en el historial y no reemplaza datos del contrato.

## Verificación

- Matriz unitaria completa para transiciones permitidas/prohibidas y reglas de estado final/operación.
- Tests de ruta para rol, validación y mapeo de `404/409/422`.
- Migración append-only, `db:guard`, pruebas y build.
