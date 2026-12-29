# Modelo de datos

Actualizado el 29 de diciembre de 2026 con la migración `0199`.
La lista completa de tablas está en la [referencia técnica](REFERENCIA.md#tablas). Aquí se
explica cómo se conectan las del ciclo comercial y qué límites tienen.

## Cuántas tablas hay

| Número | Qué cuenta |
| --- | --- |
| 191 | Declaradas en `src/lib/db/schema.ts`. Son las que lista la referencia |
| 200 | Creadas por las migraciones |

Las 9 de diferencia se usan con SQL directo: `diagnostic_event`, `integration_secret`,
`whatsapp_settings`, `whatsapp_address` (sin uso) y las 5 `modulo_insumos_*`.

## Ciclo comercial

```mermaid
erDiagram
  contact ||--o{ lead : "contact_id"
  contact |o--o{ quote : "contact_id"
  contact ||--o{ property_offer : "contact_id"
  contact |o--o{ contract_document : "contact_id"
  contact ||--o{ conversation : "contact_id"
  pipeline_stage ||--o{ lead : "stage_id"
  catalog_product ||--o{ property_offer : "property_id"
  catalog_product |o--o{ quote_item : "product_id"
  lead |o--o{ quote : "lead_id"
  contact |o--o{ expediente : "contact_id"
  contact ||--o{ attribution_event : "contact_id"
  quote ||--o{ quote_item : "quote_id"
  quote |o--o| charge : "quote_id, único por negocio"
  rental_contract |o--o{ charge : "rental_contract_id"
  charge |o--o{ payment : "charge_id"
  expediente |o--o| payment : "expediente_id, único"
  quote ||--o| project_quote : "quote_id, único por negocio"
  project ||--o{ project_quote : "project_id"
```

- Una persona puede tener varias oportunidades (`lead`). `is_primary` marca la principal.
- La cotización cuelga del contacto y, si tiene una, de su oportunidad (`lead_id`). `accepted_at`
  es la fecha de la venta. La oferta solo cuelga del contacto.
- El cierre es la tabla `closing`: varios por contacto, con oportunidad, propiedad, oferta o cotización,
  asesor, monto y moneda. Los cobros apuntan a él (`charge.closing_id`). Quitarlo lo anula (`voided_at`).
  `contact.closed_at` queda como resumen del último vigente. Dashboard, reportes y Comercial cuentan con
  `closedDeals()`: los cierres y, de respaldo, el contacto marcado por una cotización que aún no tiene el suyo.
- `expediente` puede apuntar a un contacto (`contact_id`) y guarda `closed_at`. No apunta a propiedad
  ni proyecto.
- `attribution_event` guarda de qué campaña llegó cada contacto y `contact_match`, si dos fichas son la
  misma persona. Ver [trazabilidad](trazabilidad.md).
- Un expediente recibe un solo ingreso, a propósito: es la ganancia de la negociación cerrada.
- Una cotización aceptada crea proyecto, orden de servicio y cobro en la misma operación.
  Una oferta aceptada cambia su estado y ofrece «Registrar cierre» con sus datos; no lo registra sola.

## Dinero

- Se guarda en centavos, en `bigint`.
- Todo monto guarda su moneda. Los totales se dan **por moneda, sin convertir ni sumar**
  (`src/lib/money-totals.ts`). Dashboard, Comercial y Proyectos son en pesos y dicen aparte lo demás.
- Un abono va siempre en la moneda de su cobro, y hereda de él cliente y proyecto.
- Una cotización lleva una sola moneda, la de sus productos.
- `charge.paid_amount` se recalcula al registrar o borrar un pago.

| Tabla de costos | Para qué | Cuándo se usa |
| --- | --- | --- |
| `product_cost_line` | Receta del producto, línea por línea | Costo real de una ficha |
| `service_cost` | Un costo fijo con vigencia | Margen en Comercial |
| `supplier_service` | Lo que cobra cada proveedor | Precio de compra |

## Cómo se evita mezclar negocios

- Toda consulta filtra con `scoped()`.
- Desde la `0197`, 36 relaciones comprueban además que el registro al que apuntan sea **del mismo
  negocio**: `(organization_id, contact_id)` hacia `contact (organization_id, id)`. Se revisan al
  cerrar la transacción. Viven solo en la migración, porque Drizzle no sabe escribir reglas
  aplazadas. Una tabla nueva del ciclo comercial o de dinero debe agregar la suya.
- Un contacto tiene una sola oportunidad principal activa (`lead_contact_primary_uq`).

## Relaciones que faltan a propósito

- `supplier_service.material_id` y `project_time_entry.user_id`: borrar el insumo o a la persona no
  debe tocar el servicio ni las horas.
- La etapa se une a su pipeline por clave: los del sistema se crean al abrir el tablero, después
  que sus etapas.

- `audit_event`, `instance_admin_audit` y `connect_audit` sobreviven a lo que describen.
- `landing_stat` y `ai_usage` son contadores.
- `short_link.target_id`, `notification.subject_id` y `app_event.subject_id` apuntan a tablas
  distintas según el caso.
- Las claves de proveedores (`external_id`, `google_event_id`, `wa_message_id`).

## Qué pasa al borrar

- Borrar un contacto borra 13 tablas suyas, entre ellas ofertas, conversaciones, historial de
  etapas y consentimientos. Otras 16, como cobros, pagos y cotizaciones, se conservan sin nombre.
  Desde la ficha se archiva; solo Limpieza de datos borra.
- Una propiedad con ofertas no se puede borrar: se retira.
- Un cliente con cierres no se puede borrar: se archiva, o se incluyen sus cierres en la limpieza.
- `expediente_documento` y `expediente_folder` guardan a su dueño en `scope` y `owner_id`, sin
  llave foránea. La ruta que borra al dueño debe borrar también sus archivos.
