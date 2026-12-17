# Módulo de conversaciones e inbox

> Refactor sin cambiar el comportamiento de los agentes de IA ni las integraciones activas.

## Alcance

Separar reglas puras, puertos, adaptadores y servicios de aplicación en `src/modules/conversations/`. Las interfaces públicas permiten consultar conversaciones y solicitar envíos con `BusinessContext`; la ingesta sigue delegando en el pipeline actual, incluido el disparo del agente.

## Criterios

- `domain/`: identidad por canal, ventana de respuesta y estados monotónicos.
- `application/`: consultas, envío y recepción con contexto y permisos centralizados.
- `infrastructure/`: adaptadores a `src/server/inbox/**` sin mover firmas.
- Ningún componente visual ni agente cambia: las rutas y `maybeRunAgentTurn` permanecen intactos.
- Pruebas: `tests/unit/conversations-module.test.ts`.

## Estado

- [x] Dominio y puertos.
- [x] Adaptadores legacy.
- [x] Interfaces públicas de consulta y envío.
- [x] Ingesta delegada sin tocar IA.
- [x] Pruebas unitarias y gates.
