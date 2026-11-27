# 025 — Retiro de marketing heredado y embudo comercial

**Carril:** ciclo completo (el cambio elimina tablas y contratos legacy; el embudo CRM y la dashboard deben seguir disponibles).  
**Estado:** aprobado para implementación por Etapa 0; alcance basado en la decisión del dueño del 2026-11-19.  
**Constitución:** versión 2.0.0, foco Lumark Propiedades.

## Problema

El CRM heredado expone GA4, Meta/Google Ads, campañas planeadas, atribución/CAPI, experimentos, órdenes de Marketplace y costos de prestación/producto. No son parte del alcance aprobado de Lumark Propiedades. Sus componentes están mezclados con el hub `commercial` y el dashboard, por lo que retirar módulos sin una frontera puede romper el embudo, el dashboard financiero o el pipeline.

## Decisiones vigentes

- Mantener el embudo comercial construido con leads, cambios de etapa, cotizaciones y pagos.
- Retirar la configuración y lectura de GA4 del producto visible y de las rutas activas. Las credenciales heredadas guardadas en el JSON cifrado de `integration` no se borran en esta fase.
- Retirar campañas publicitarias, Meta/Google Ads, atribución/CAPI, experimentos, órdenes de Marketplace y costos de servicio/producto heredados.
- `commercial` conserva resumen, ventas, embudo, operación y calidad que se calculan con capacidades conservadas. Elimina publicidad, tráfico GA4, rentabilidad basada en service_cost/Marketplace, adquisición basada en attribution_event y experimentos.
- El dashboard conserva proyectos, tareas, cotizaciones, cuentas por cobrar, pagos, gastos, inbox, contactos, Gantt, embudo y salud de automatizaciones/webhooks/mensajes. Retira solo marketing/ads/CAPI y los importes de service_cost de la query.
- `catalog_product`, inventario de productos y `product_image` no se retiran; sí se retira su receta de costo `product_cost_line`, que no tiene uso en el modelo inmobiliario acordado.
- La tabla activa `marketplace_credentials` se conserva temporalmente junto con el conector aún activo; su retiro pertenece al hito separado de canales. No se conserva ni consulta `marketplace_order`.
- Las campañas de correo masivo (broadcast/email campaigns) quedan fuera; no forman parte de este spec salvo evitar que se confundan con campañas publicitarias. El envío y bandeja de correo individual se conservan.

## Historias de usuario

### US1 — Operar el CRM sin marketing heredado (P1)

Como administrador de una inmobiliaria, quiero que la interfaz, la dashboard y las rutas activas no ofrezcan GA4, Ads, CAPI, experimentos, órdenes Marketplace o costos heredados, para concentrarme en propiedades, leads, visitas, contratos y cobranza.

**Prueba independiente:** abrir Ajustes/Conexiones, dashboard y `commercial`; no aparecen funciones de GA4/marketing ni se invocan endpoints de proveedores.

**Aceptación:**
1. Given una sesión autenticada, When se abre Configuración/Conexiones y Marketing, Then no hay campos/tarjetas GA4, Meta Ads o Google Ads.
2. Given la dashboard, When carga las áreas operativas, Then no falla una CTE por tablas retiradas y continúan mostrándose proyectos, finanzas, pipeline, inbox, contactos y calidad operacional.
3. Given una llamada autenticada a un endpoint legacy retirado, When se solicita `/api/analytics/*`, `/api/ads/*`, `/api/google-ads/*` o `/api/settings/capi/*`, Then el recurso no queda expuesto como una función operativa.

### US2 — Consultar el embudo comercial conservado (P1)

Como administrador o asesor autorizado, quiero seguir viendo el embudo del CRM, las tasas de conversión, cotizaciones y motivos de pérdida, para dar seguimiento a las oportunidades inmobiliarias.

**Prueba independiente:** abrir la sección Comercial del dashboard y la API de métricas; confirmar resultados con datos de leads/cotizaciones/pagos de la organización.

**Aceptación:**
1. Given leads con eventos de etapa dentro del tenant, When se carga el embudo, Then aparecen nuevos/calificados/cotizados/ganados y motivos de pérdida según el período.
2. Given el retiro de Ads/campañas/costos/Marketplace, When se carga el embudo, Then no hace consultas a esas tablas ni falla la respuesta.
3. Given una organización, When solicita métricas, Then todos los datos siguen limitados a su `organization_id`.

### US3 — Mantener instalaciones con datos legacy (P2)

Como operador, quiero aplicar la nueva versión a una base con tablas heredadas, para que el sistema arranque y el código nuevo no consulte esas tablas.

**Prueba independiente:** aplicar migraciones a la base local ya existente, verificar integridad del journal y confirmar que las tablas retiradas ya no están presentes.

**Aceptación:**
1. Given migraciones anteriores aplicadas, When corre la nueva migración de retiro, Then se eliminan tablas legacy en orden FK sin editar migraciones antiguas.
2. Given la lista completa de migraciones, When corre `pnpm db:guard`, Then todos los tags tienen SQL y no hay huérfanos/duplicados.
3. Given un deploy nuevo, When se ejecuta `pnpm db:migrate` y luego `pnpm build`, Then la aplicación inicia y los endpoints activos compilan.

## Casos límite

- Un perfil no tiene credenciales de GA4/Ads: las secciones conservadas del CRM siguen cargando.
- La instancia tiene registros legacy cifrados en `integration`: el retiro no imprime ni revela sus valores y no los borra automáticamente.
- La consulta del dashboard se ejecuta con cero leads, cotizaciones o pagos: tasas aparecen vacías/no disponibles como antes, no divide por cero.
- Una llamada al endpoint de métricas `commercial` omite filtros opcionales: devuelve el embudo de la organización y no evalúa filtros Ads/costos.

## Requisitos funcionales

- **FR-001:** El sistema MUST ocultar GA4 de Conexiones, Marketing, dashboard y `commercial`.
- **FR-002:** El sistema MUST dejar de leer GA4 y detener llamadas a su Data API desde las superficies activas.
- **FR-003:** El sistema MUST retirar las interfaces/rutas CRUD de campañas, órdenes Marketplace y costos heredados.
- **FR-004:** El sistema MUST preservar `catalog_product`, inventario y fotos; no confundir fotos de producto con fotos de propiedad futuras.
- **FR-005:** El sistema MUST conservar el embudo derivado de `lead_stage_event`, `quote`, `payment`, `contact` y `lead` con el scope de organización.
- **FR-006:** El sistema MUST mantener el dashboard financiero/operacional y remover dependencias SQL a tablas que la migración retire.
- **FR-007:** La migración nueva MUST retirar tablas legacy únicamente después de quitar sus lectores/escritores, en orden de FK y sin editar migraciones previas.
- **FR-008:** Las filas legacy de `integration` para ga4/ads MUST permanecer intactas hasta una política de retención separada; el API ya no permitirá acceder a ellas por proveedor.
- **FR-009:** Los nombres de rutas retiradas MUST devolver 404 y no ejecutar llamadas a proveedores.
- **FR-010:** Las APIs conservadas MUST continuar usando autorización de servidor y consultas tenant-scoped.

## Entidades afectadas

- **Comercial CRM conservado:** lead/stage events, quote/quote events, charge, payment, expense, contact y acquisition channel.
- **Legacy a retirar:** campaign/campaign insight/ad set/ad creative, ad attribution/attribution event/conversion event/CAPI settings, experiment/variant/observation, marketplace order, service cost, product cost line y Google Ads metrics.
- **Integración genérica:** registros cifrados legacy en `integration`; se conservan sin endpoint de lectura/escritura específico.
- **Dashboard:** agregación sobre tablas conservadas; se elimina CTE/JSON para anuncios, CAPI y costos de servicio.

## Criterios de éxito

- `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` y `pnpm db:guard` pasan.
- Todas las tablas enumeradas en legacy dejan de ser referenciadas por runtime activo y se retiran con una migración append-only.
- La dashboard y el embudo comercial responden igual con y sin datos de Ads/GA4, con períodos vacíos y con varias organizaciones.
- No se hace ninguna petición externa GA4/Ads/CAPI al abrir la dashboard o Conexiones.

## Suposiciones

- Los datos de Ads/attribution/experimentos/costos son legacy descartable para este CRM; el dueño no pidió exportación/backfill.
- Credenciales cifradas genéricas pueden permanecer como filas inertes; no son leídas ni serializadas al cliente.
- El `commercial` del dashboard mantiene embudo y métricas CRM, mientras la pantalla heredada de registros y sus formularios desaparecen.
