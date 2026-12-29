# 028. Proveedores, resiliencia y monitoreo

## Objetivo

Que la falla de un servicio externo no detenga el CRM, que se sepa cuál falló y qué hacer, y que se
pueda sustituir sin rehacer el sistema. Sin reconstruir lo que ya funciona.

## Decisiones

1. **Una puerta HTTP**, `providerFetch`, con el mismo contrato que `fetch`. Sustituye las llamadas
   sueltas sin cambiar la lógica de cada adaptador.
2. **El corte solo detiene lecturas de fondo.** Lo que pide una persona se intenta. Un envío siempre se intenta y nunca se repite aquí.
3. **La salud se mide con el tráfico real**, en memoria. El historial son eventos en `app_event`.
4. **Solo la IA cambia sola de proveedor**, y solo si el dueño configuró el respaldo. Los mensajes
   no: podrían duplicarse o salir desde otro número.
5. **Lista cerrada de proveedores de IA** para no abrir una puerta a direcciones internas.
6. **Sin migración:** el respaldo usa `integration`, que ya cifra sus credenciales.

## Criterios de aceptación

Los ocho escenarios de `scripts/e2e-resiliencia.mjs`: proveedor sin respuesta, token vencido, límite,
webhook repetido, escrituras simultáneas, doble toma de un evento, alternativa sin capacidades y
recuperación.
