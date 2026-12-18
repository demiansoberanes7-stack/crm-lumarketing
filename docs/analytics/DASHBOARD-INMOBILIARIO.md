# Dashboard analítico inmobiliario

Documento vivo del proyecto. Cada métrica responde **¿qué decisión tomo y qué acción sugiere?**; ninguna se muestra por adorno. Se actualiza en cada fase.

## Arquitectura

- Cálculos puros: `src/server/real-estate-analytics/compute.ts`.
- Agregaciones SQL con `scoped()` y filtro por asesor: `src/server/real-estate-analytics/query.ts`.
- Orquestación y tarjetas (valor + comparación + acción): `src/server/real-estate-analytics/service.ts`.
- Endpoint: `GET /api/analytics/real-estate?period=30d|90d|1y`, con `withBusinessContext` y `authorizationScope`.
- UI: sección `Inmobiliario · Analítica` dentro de `src/components/dashboard/dashboard-client.tsx`.
- Reglas heredadas: denominador 0 → `null` (`safeDivide`/`safePercent` de `src/server/metrics/compute.ts`); sin fechas ni IDs en labels; montos en centavos; nunca mezclar monedas.

## Permisos

| Rol | Qué ve |
|---|---|
| `owner` / `admin` | Todos los leads, conversaciones, visitas y propiedades del negocio; comparativo por asesor. |
| `member` (asesor) | Solo registros donde `contact.assigned_user_id = userId` o `booking.user_id = userId`. No ve el comparativo de otros asesores. |

El filtro se aplica en SQL (`authorizationScope(ctx, "contacts:read")` → `{userId, admin}`), no en el cliente. El endpoint nuevo corrige la carencia de `/api/dashboard`, que agrega todo el tenant sin distinción de rol.

## Fase 1 — Analítica descriptiva

| Métrica | Definición y decisión | Fórmula | Origen / frecuencia | Asesor | Administrador | Acción sugerida | Límite |
|---|---|---|---|---|---|---|---|
| **Tasa de cierre** | Leads ganados ÷ leads creados. Decide invertir en volumen o en conversión. | `safePercent(ganados, leads)`; comparación vs periodo anterior | `lead`, `lead_stage_event`, `pipeline_stage`; cada petición | Solo sus leads | Todo el negocio | Si baja vs anterior o <20 %, revisar la etapa con peor conversión antes de aumentar volumen | No hay `closed_at` persistido: se usa etapa ganada dentro de la ventana |
| **Leads nuevos** | Leads creados en el periodo. Dimensiona carga comercial. | `count(lead)` | `lead`, `contact`; cada petición | Solo asignados | Todos | Si baja, revisar fuentes antes de atribuirlo al equipo | Máximo 20 000 filas por consulta |
| **Embudo por etapas** | Leads que alcanzaron cada etapa, conversión respecto a la etapa anterior y días promedio en ella. Decide dónde intervene. | Conteo distinto por `to_stage_id`; conversión `safePercent(etapa_n, etapa_n-1)`; permanencia =media entre eventos consecutivos del mismo lead | `lead_stage_event`, `pipeline_stage.position`; cada petición | Solo sus leads | Completo | Atacar la etapa con peor conversión y mayor permanencia | Permanencia es media (sensible a outliers); etapas sin evento posterior no tienen duración |
| **Leads por fuente** | Volumen y tasa de cierre por `contact.source` (o canal de conversación). Decide dónde invertir en adquisición. | `wins ÷ leads` por fuente | `contact.source`, `conversation.channel`, `lead`; cada petición | Solo asignados | Completo | Priorizar fuentes con buena tasa aunque tengan poco volumen | `source` es el capturado al alta; no distingue UTM por lead |
| **Primera respuesta** | Mediana de minutos entre primer mensaje entrante y primera saliente. Detecta oportunidades perdidas por lentitud. | `median(first_response_at − first_inbound_at)`; `% ≤1 h` | `conversation.first_inbound_at`, `conversation.first_response_at`; captura en ingesta/envío | Solo sus conversaciones | Todas | Si mediana >1 h, rotar guardia; si no hay dato, capturar columnas nuevas | Solo aplica a conversaciones posteriores a la migración 0142 |
| **Leads sin seguimiento** | Leads sin eventos de etapa en 7 días. Elige a quién contactar hoy. | `lead.created_at < now−7d AND lead.id NOT IN (eventos recientes)` | `lead`, `lead_stage_event`; cada petición | Solo asignados | Todos | Contactar primero los de mayor antigüedad | Ventana fija de 7 días, parametrizable en fase posterior |
| **Visitas sin resultado** | Visitas pasadas sin `visit_outcome`. Cierra el ciclo de visita. | `booking.activity_type='visita' AND scheduled_at < now AND visit_outcome IS NULL` | `booking`; cada petición | Solo sus visitas | Todas | Pedir al responsable que registre resultado | Requiere usar el nuevo tipo de actividad `visita` |
| **Propiedades sin actividad** | Inmuebles disponibles sin ofertas en 30 días. Detecta inventario estancado. | `catalog_product.estado='disponible' AND id NOT IN (ofertas últimos 30d)` | `catalog_product`, `property_offer`; cada petición | Solo asignadas (fase posterior) | Todo el inventario | Revisar precio, fotos y difusión antes de bajar precio | No considera visitas ni consultas de ficha todavía |
| **Rendimiento por asesor** | Leads, visitas, cierres e ingresos por responsable. Evalúa desempeño. | Agrupado por `contact.assigned_user_id` / `booking.user_id` | `lead`, `contact`, `booking`, `user`; cada petición | Solo su fila | Comparativo completo | Enfocar coaching en quien tenga más leads y menos cierres | Comisión real se incorpora en Fase 2 |

### Cambios de esquema de la Fase 1

Migración `drizzle/0142_real_estate_phase1.sql`:

| Tabla | Columna | Captura |
|---|---|---|
| `conversation` | `first_inbound_at` | `src/server/inbox/ingest.ts`: `LEAST` del timestamp entrante; resiste webhooks fuera de orden. |
| `conversation` | `first_response_at` | `src/server/inbox/send.ts`: `coalesce` en el primer mensaje saliente persistido. |
| `booking` | `visit_outcome` | En el detalle de una visita marcada realizada, selector “Resultado de la visita” (`src/components/agenda/booking-detail.tsx` → `PATCH /api/bookings/[id]`). “No asistió” desde el estado de la cita también captura `no_show`. |

Además se añadió `visita` a `src/lib/agenda/activity-types.ts` para no depender de nombres de etapa en español.

`ensureRealEstatePhase1Schema()` mantiene la compatibilidad con imágenes anteriores a la migración.

### Cómo se actualiza

Cada petición consulta PostgreSQL directamente (sin caché) y devuelve `{period, window, scope, generatedAt, cards, phase1, limitations}`. No se mezclan periodos: la comparación usa una ventana previa de la misma longitud.

## Fase 2 — Valor del cliente

| Métrica | Definición y decisión | Fórmula | Origen / frecuencia | Asesor | Administrador | Acción sugerida | Límite |
|---|---|---|---|---|---|---|---|
| **Valor del cliente** | Comisión estimada por compras + 12 × renta mensual. Prioriza la agenda de atención. | `purchaseCents + commissionCents + 12 × mrrCents`; comisión = `current_amount_cents × commission_rate_bps ÷ 10000` | `property_offer`, `catalog_product`, `rental_contract`, `contact`; cada petición | Solo sus clientes | Todos | Llamar primero a los de mayor valor | Comisión **estimada**, no liquidada; no hay tabla de comisiones |
| **Inversionista recurrente** | Cliente con ≥2 compras aceptadas. Detecta perfil para ofrecer nuevas propiedades. | `purchases >= 2` | `property_offer`; cada petición | Solo sus clientes | Todos | Ofrecer inventario nuevo antes que a clientes ocasionales | Requiere ofertas en estado `aceptada` |
| **Cliente dormido con potencial** | Cliente con valor >0 y sin actividad en 90 días. Decide reactivación. | `lifetimeValue > 0 && now − contact.updated_at > 90d` | `contact.updated_at`; cada petición | Solo sus clientes | Todos | Reactivar con una propiedad acorde a su historial | `contact.updated_at` es proxy de actividad; no registra visitas ni mensajes |
| **Alto valor** | Cliente en el cuartil superior de valor. Define quién merece trato preferente. | `lifetimeValue >= percentil 75 de valores positivos` | Agregado en memoria; cada petición | Solo sus clientes | Todos | Asignar seguimiento nominal del dueño del negocio | Con <4 clientes con valor, el umbral se considera no aplicable |
| **Ingreso recurrente mensual (MRR)** | Suma de rentas de contratos vigentes. Mide base ingresos estable. | `sum(monthly_rent) WHERE status='vigente'` | `rental_contract`; cada petición | Solo sus contratos | Todos | Proteger la cartera vigente | Moneda única MXN; no se mezclan currencies |
| **Vencimientos próximos** | Contratos vigentes que terminan en ≤60 días. Anticipa vacancia. | `0 <= end_date − now <= 60d` | `rental_contract.end_date`; cada petición | Solo sus contratos | Todos | Iniciar renovación | Sin fecha = no computable, se reporta "sin fecha" |
| **Riesgo de no renovación** | Contrato por vencer sin pago en 45 días. Prioriza cobranza. | `expiring && (now − max(payment.fecha) > 45d)` | `rental_contract`, `charge`, `payment`; cada petición | Solo sus contratos | Todos | Contactar al inquilino y al responsable | Sin pagos registrados se marca riesgo, no "sin dato" |
| **Atención prioritaria** | Unión de alto valor y dormidos con valor. Ordena la agenda diaria. | `priority = alto_valor || dormido_potencial` | Agregado en memoria; cada petición | Solo sus clientes | Todos | Trabajar primero esta lista | No considera urgencia de obra ni tenga deuda |

### Cambios de esquema de la Fase 2

Ninguno. Se usan columnas existentes: `property_offer.current_amount_cents`, `catalog_product.commission_rate_bps`, `rental_contract.*`, `payment.fecha`, `contact.updated_at` y `attribution_event.source='referido'`.

## Fase 3 — Precios y valor de propiedades

| Métrica | Definición y decisión | Fórmula | Origen / frecuencia | Asesor | Administrador | Acción sugerida | Límite |
|---|---|---|---|---|---|---|---|
| **Lista vs cierre** | Diferencia entre precio publicado y precio cerrado por tipo y zona. Calibra precios de lista. | `safePercent(promedio lista − promedio cierre, promedio lista)` | `property_offer.asking_price_cents`, `closed_price_cents`, `catalog_product.tipo/zone`; cada petición | Solo sus propiedades | Todo el inventario | Si descuento >10 %, ajustar lista antes de recortar comisión | Sin `closed_price_cents` la fila cuenta para lista pero no para descuento |
| **Días en mercado** | Días desde alta de la propiedad. Detecta inventario estancado. | `now − catalog_product.created_at` | `catalog_product`; cada petición | Solo sus propiedades | Todas | Revisar ficha y difusión de las de más días | `created_at` es alta en CRM, no fecha de listado real |
| **Señal de sobreprecio** | Propiedad disponible con días >1.3× promedio de su tipo en la zona. Decide revisar precio. | `days > zoneAvgDays × 1.3` | Agregado en memoria; cada petición | Solo sus propiedades | Todas | Comparar precio por m² con inventario similar antes de bajar | Zona nueva aparece como `sin_zona`; la media se vuelve frágil |
| **Precio por m²** | Mediana de `price ÷ surface_m2` por zona y tipo. Compara contra inventario propio. | `median(precio/superficie)` del grupo | `catalog_product.price`, `surface_m2`, `zone`, `tipo`; cada petición | Solo sus propiedades | Todo el inventario | Ajustar precio de quien esté por encima de la mediana | Sin superficie tipada se excluye la propiedad; datos anteriores a 0143 no la tienen |
| **Comisión neta por operación** | Comisión estimada menos costos directos. Evalúa rentabilidad real. | `closed_price × commission_rate_bps ÷ 10000 − sum(quantity × unit_price_cents)` | `property_offer`, `catalog_product`, `product_cost_line`; cada petición | Solo sus operaciones | Todas | Priorizar operaciones con neta positiva; revisar costos de las negativas | Comisión no está liquidada; costo directo no incluye gastos indirectos |

### Cambios de esquema de la Fase 3

Migración `drizzle/0143_real_estate_phase3.sql`:

| Tabla | Columna | Captura |
|---|---|---|
| `catalog_product` | `zone`, `surface_m2`, `operation` | Formulario/carga de inventario; se inicializan vacías para inventario anterior. |
| `property_offer` | `closed_price_cents`, `closed_at` | `src/server/offers/service.ts` al registrar evento `aceptada`. |

`ensurePropertyOffersSchema()` añade las columnas en imágenes anteriores. No se migraron valores de `caracteristicas` jsonb: se conservan como fuente legada y la nueva lectura prefiere las columnas tipadas.

## Fase 4 — Pronósticos

| Métrica | Definición y decisión | Fórmula | Origen / frecuencia | Asesor | Administrador | Acción sugerida | Límite |
|---|---|---|---|---|---|---|---|
| **Ingresos proyectados** | Media móvil de 3 meses × factor estacional, con rango. Planifica cobranza e inversión sin un número falso. | `base = MA3(últimos 3 meses) × factor(mes)`; `rango = base × (1 ± MAD)`; MAD acotado a [0.1, 0.6] | `lead_stage_event`, `lead.amount_cents`; cada petición | Solo sus cierres | Todos | Usar el rango bajo/alto, nunca el punto central como compromiso | Con <6 meses de historia el rango es suposición amplia |
| **Estacionalidad** | Factor por mes del año respecto a la media móvil. Ajusta expectativas por temporada. | `factor = promedio(valor_mes ÷ MA3_mes)`; si <2 muestras, factor 1 | Serie histórica; cada petición | Solo sus cierres | Completos | Planear campañas en meses con factor alto | Requiere al menos dos años para ser robusto; se muestra `samples` |
| **Meta vs avance proyectado** | Proyección del mes ÷ meta registrada. Decide ajustar esfuerzo antes de fin de mes. | `safePercent(proyectado, target_cents)` | `analytics_target`; cada petición | Meta de equipo y la suya | Metas de equipo y por asesor | Si <100 %, priorizar leads por valor esperado | Sin meta capturada se muestra "sin dato", no 0 % |
| **Histórico mensual** | Cierres e ingresos por mes (últimos 24). Base auditable del pronóstico. | `group by month(occurred_at)` | `lead_stage_event`; cada petición | Solo sus cierres | Completos | Validar seasonality contra la serie antes de creerla | `amount_cents` nulo cuenta como 0 en el ingreso |

### Cambios de esquema de la Fase 4

Migración `drizzle/0144_real_estate_phase4.sql`: tabla `analytics_target` con `organization_id`, `user_id` (null = equipo), `month` (YYYY-MM) y `target_cents`. Captura: `POST /api/analytics/real-estate/targets`, restringido a `finances:write` (administración). Un asesor ve la meta de equipo y la suya, nunca las de los demás.

El método es deliberadamente simple (media móvil + estacionalidad). No se incorpora un modelo más complejo porque no hay evidencia de que mejore sobre esta línea base con el volumen actual.

## Fase 5 — Modelos predictivos y recomendaciones

| Métrica | Definición y decisión | Fórmula | Origen / frecuencia | Asesor | Administrador | Acción sugerida | Límite |
|---|---|---|---|---|---|---|---|
| **Probabilidad de cierre** | Puntaje logístico transparente con factores observables. Prioriza seguimiento. | `sigmoid(−1.2 + 0.8·respuesta≤1h + 1.1·visita + 0.9·oferta + 0.25·min(avance,4) + 0.000002·monto − 0.3·antiguedad>30d)` | `lead`, `lead_stage_event`, `conversation`, `booking`, `property_offer`; cada petición | Solo sus leads | Todos | Revisar primero los factores con contribución negativa | Pesos fijos, no entrenados; requiere validación con volumen |
| **Valor esperado** | Probabilidad × comisión estimada. Ordena la agenda diaria. | `probability × (amount_cents × commission_rate_bps ÷ 10000)` | Igual que arriba; cada petición | Solo sus leads | Todos | Llamar primero al mayor valor esperado | No incluye cobranza ni probabilidad de pago |
| **Recomendación de propiedades** | Inventario acorde al historial de compra/renta y precio del cliente. Sugiere siguiente oferta. | Reglas explicables: precio dentro de 0.6–1.5× valor histórico (+2), perfil renta/venta (+1) | `customer_value`, `catalog_product`; cada petición | Solo sus clientes | Todos | Enviar máximo 3 propiedades por cliente con la razón mostrada | No usa búsquedas de portal ni UTM por cliente todavía |
| **Lift del modelo** | Mejora del valor esperado frente a regla simple (tasa histórica para todos). Decide conservar o reemplazar regla. | `safePercent(valor_modelo − valor_base, valor_base)` | `lead`, `lead_stage_event`, `property_offer`; cada petición | Solo sus leads | Todos | Si lift ≤0 o muestra <100, mantener la regla simple | Sin inferencia causal; evaluación in-sample, no validación temporal |

La línea base es deliberadamente simple y se muestra junto al modelo. No se usa `exactly-once`, predicciones ocultas ni servicios externos.

### Factores y privacidad

Los factores son contadores y tiempos ya presentes en el CRM; no se usan mensajes, notas, teléfonos ni datos fiscales. La tarjeta de cada lead expone la contribución de cada factor para que el asesor pueda cuestionarla.

### Cambios de esquema de la Fase 5

Ninguno. La versión del modelo se reporta como `rule-logistic-v1` y se registrará en la Fase 7.

## Fase 6 — Experimentación

| Métrica | Definición y decisión | Fórmula | Origen / frecuencia | Asesor | Administrador | Acción sugerida | Límite |
|---|---|---|---|---|---|---|---|
| **Resultado por variante** | Tasa de éxito y valor medio por variante de un experimento. Decide adoptar o descartar una variante. | `conversiones ÷ asignaciones × 100` por variante; `avg(outcome_cents)` | `analytics_experiment*`; cada petición | Solo experimentos creados por él | Todos | Adoptar solo la variante con lift positivo y muestra suficiente | Métrica primaria se registra al crear el experimento |
| **Lift contra control** | Diferencia relativa frente a la variante control. Decide si el cambio vale la pena. | `safePercent(tasa_variante − tasa_control, tasa_control)` | Igual que arriba | Igual que arriba | Igual que arriba | Comparar también el valor medio, no solo la tasa | Sin variante control no se calcula lift |
| **Aviso de muestra** | Alerta cuando alguna variante tiene <100 asignaciones. Evita conclusiones prematuras. | `reliable = todas las variantes con samples ≥ 100` | Agregado en memoria; cada petición | Igual que arriba | Igual que arriba | Seguir asignando; no reportar ganador todavía | Umbral fijo de 100, configurable en `analyzeExperiments` |

### Cambios de esquema de la Fase 6

Migración `drizzle/0145_real_estate_phase6.sql`: `analytics_experiment`, `analytics_experiment_variant` y `analytics_experiment_assignment` con unicidad por organización/experimento/entidad para evitar doble asignación. Captura: `POST /api/analytics/real-estate/experiments` con `action=create` o `action=assign`, restringido a `contacts:write`.

No se usa inferencia estadística avanzada: el aviso de muestra es una regla explícita y visible.

## Fase 7 — Operación de los modelos

| Métrica | Definición y decisión | Fórmula | Origen / frecuencia | Asesor | Administrador | Acción sugerida | Límite |
|---|---|---|---|---|---|---|---|
| **Campos críticos vacíos** | Conteo de contactos/inmuebles sin fuente, responsable, zona o superficie. Decide priorizar captura. | `count(*) filter (campo is null)` y `% = safePercent(vacíos, total)` | `contact`, `catalog_product`; cada petición | No visible | Visible | Completar primero el campo con mayor % de vacíos | No mide corrección semántica, solo presencia |
| **Duplicados de identidad** | Número de contactos repetidos por `wa_identity`. Evita doble conteo de clientes. | `sum(count−1)` sobre grupos con `count>1` | `contact.wa_identity`; cada petición | No visible | Visible | Depurar duplicados antes de medir valor por cliente | No fusiona registros automáticamente |
| **Deriva de predicciones** | Diferencia mensual entre acierto observado y probabilidad promedio predicha. Decide reentrenar. | `accuracyPct − predictedAvgPct` por mes | `analytics_prediction_log`; cada petición | No visible | Visible | Si |desviación| >15 pp en un mes, revisar y reentrenar | Requiere outcomes registrados; sin ellos se muestra "sin dato" |
| **Registro de versiones** | Historial de modelos con estado y métricas. Audita qué versión produjo cada predicción. | Tabla `analytics_model_version` | `analytics_model_version`; cada petición | No visible | Visible | Mantener una sola versión `activo` y fechar el reentrenamiento | No hay entrenamiento automático; el registro es manual |

### Cambios de esquema de la Fase 7

Migración `drizzle/0146_real_estate_phase7.sql`: `analytics_model_version` y `analytics_prediction_log` con unicidad por modelo/entidad. El registro de outcomes se hace vía las tablas de experimentos y predicciones; la lectura de esta fase es administrativa.

### Plan de reentrenamiento

1. Registrar cada versión con sus métricas de evaluación de la Fase 5.
2. Registrar predicciones y resultados reales en `analytics_prediction_log`.
3. Revisar mensualmente la desviación; si supera 15 puntos porcentuales, revisar datos antes de reentrenar.
4. Reentrenar con al menos tres meses de resultados y comparar contra `rule-logistic-v1` con la misma métrica de negocio.
5. Promover la nueva versión solo si mejora la línea base y conservar la anterior para auditoría.
