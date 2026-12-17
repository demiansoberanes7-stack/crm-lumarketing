# Tareas

- [x] `src/lib/events/business/catalog.ts` con cinco eventos v1.
- [x] `bus.ts` con creación validada, publicación y suscripción por empresa/tipo.
- [x] `docs/architecture/BUSINESS_EVENTS.md` con ejemplos de publicación y consumo.
- [x] `tests/unit/business-events.test.ts`.
- [x] Outbox transaccional: tabla, migración `0137`, guard y servicio de despacho.
- [x] `contact.created` registrado en la misma transacción del alta de contacto.
- [x] Pruebas de consistencia transaccional y recuperación (`business-event-outbox.test.ts`).
- [ ] Instrumentación progresiva del resto de módulos productores (fuera de alcance).
