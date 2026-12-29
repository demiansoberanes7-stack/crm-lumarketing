# Plan

- **Datos**: ampliar `attribution_event`, `quote`, `expediente`, `expense`,
  `conversion_event`, `app_event`, `meta_form_lead` y `ad_creative`; tabla nueva
  `contact_match`. Migración 0198, solo agrega.
- **Reglas puras**: `src/lib/attribution.ts`, `src/lib/trace-report.ts`,
  `src/lib/trace-quality.ts`. Se prueban sin base.
- **Captura**: `src/server/attribution/` (llegada, anuncio, árbol de campañas) y
  `src/lib/landing-tracking.ts`.
- **Venta**: `src/server/leads/sale.ts`, una sola puerta para cotización y expediente.
- **Consulta**: `src/server/traceability/`. Una transacción con tope de 15 s.
- **Pantalla**: `src/components/trace/` y la tarjeta de la ficha.

| Decisión | Por qué |
|---|---|
| Sin plazo de vencimiento | las compras de inmuebles tardan meses |
| Cobrado, no contratado, para el retorno | el dinero recibido es el que paga el anuncio |
| Calcular al consultar, sin tablas de resumen | un resumen guardado se desactualiza; el volumen no lo pide |
| Confirmar repetidos sin mezclar fichas | mezclar no se puede deshacer |
