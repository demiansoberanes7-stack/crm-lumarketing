# Estado `borrador` del catálogo

> Especificación escrita antes de la implementación (2026-12-15). Iniciativa R-12, decisión D-05.

## Alcance

Alinear la restricción SQL `catalog_product_estado_check` con el catálogo canónico de `INVENTARIO_ESTADOS`, que ya incluye `borrador` en Zod y en la UI. No reescribe ni borra filas.

## Criterios de aceptación

- La migración `0135` recrea el CHECK con los seis estados: `disponible`, `reservado`, `vendido`, `rentado`, `retirado`, `borrador`.
- `schema.ts` declara el mismo CHECK sobre `catalog_product.estado`, de modo que `db:guard` y el modelo dejan de divergir.
- Un borrador puede persistirse sin violar la restricción; los estados anteriores siguen siendo válidos.
- `check-migrations`, typecheck, lint, tests y build pasan.

## Fuera de alcance

- Cambiar el significado de `available` ni los filtros de la UI de catálogo.
- Aplicar la migración a una base real en esta sesión.
