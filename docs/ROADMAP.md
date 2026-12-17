# Roadmap — evolución hacia el monolito modular

> **Estado (actualizado 2026-12-15):** propuesta priorizada con implementación parcial de las bases. Existen contexto/permisos centralizados, shared kernel, vault, auditoría y el módulo contacts en curso; no hay iniciativa marcada **Hecha**.
> **Fuente:** `docs/architecture/TARGET_ARCHITECTURE.md`, las tres auditorías y el estado durable de `docs/PROGRESS.md`.

## Cómo leer la priorización

| Dimensión | Valores |
|---|---|
| Prioridad | **P0** = corrige un riesgo de integridad/seguridad o habilita las reglas de arquitectura; **P1** = cambios estructurales de la fase 1–3; **P2** = consistencia, rendimiento y cobertura; **P3** = mantenibilidad y deuda de UI. |
| Dependencia | Otras iniciativas que deben cerrarse antes. `—` significa que puede ejecutarse de inmediato sin bloqueo arquitectónico. |
| Riesgo | **Bajo** = local y reversible con tests; **Medio** = toca fronteras entre módulos o contratos; **Alto** = toca colas, envío a proveedores, IA o restricciones de BD con datos vivos. |
| Verificación | Gate técnico (`db:guard`, typecheck, lint, test, build) + comprobación observable; los cambios de comportamiento exigen E2E con mocks y verificación en vivo según `docs/sdd-workflow.md`. |

## Fases

| Fase | Objetivo | Iniciativas |
|---|---|---|
| 0 — Bases | Hacer cumplible la arquitectura objetivo | R-01, R-02, R-12 |
| 1 — Fronteras | Romper ciclos y crear contratos de dominio | R-03, R-04, R-14 |
| 2 — Eventos | Persistencia y proyecciones de eventos | R-05, R-06, R-13 |
| 3 — Integraciones | Un adaptador, una credencial, una firma | R-07, R-08 |
| 4 — IA autorizada | Registro de herramientas y auditoría | R-09, R-10 |
| 5 — Datos y calidad | Tenant, métricas, cobertura y UI | R-11, R-15, R-16, R-17, R-18 |

## Iniciativas priorizadas

| Id | Mejora | Prioridad | Dependencia | Riesgo | Justificación / evidencia | Cierre esperado |
|---|---|---|---|---|---|---|
| **R-01** | Test de arquitectura que prohíba imports cruzados entre dominios y escrituras de tabla ajena | P0 | — | Bajo | Ciclo `inbox/send → inbox/ingest → ai/* → inbox/send` y acoplamientos de `MODULE_DEPENDENCIES.md` | CI falla al añadir un import prohibido; lista blanca de shared kernel |
| **R-02** | Contratos públicos por dominio y shared kernel mínimo (`auth`, `tenant`, `errors`, `events`, `contracts`) | P0 | R-01 | Medio | Los dominios se llaman hoy por imports directos y SQL de otro dueño | Cada módulo expone un `contracts/` con DTO Zod; dominio dueño declarado |
| **R-12** | Resolver la divergencia `catalog_product_estado_check` vs el estado `borrador` permitido por Zod/UI | P0 | — | Medio | `DATABASE_SCHEMA.md`: la migración `0093` excluye `borrador`; `catalog-schema.ts` lo acepta y el cliente lo envía | Decisión ADR + verifying en BD de prueba; sin borrado de datos |
| **R-03** | Romper el ciclo estático entre `inbox/send.ts` e `inbox/ingest.ts` moviendo `serializeMessage` al shared kernel | P0 | R-02 | Alto | `MODULE_DEPENDENCIES.md`: ciclo por imports y efecto de arranque | Sin import directo send↔ingest; E2E de envío y recepción verde |
| **R-04** | Convertir el ciclo mixto `automation-events ↔ automation-queue` en contrato de eventos explícito | P1 | R-02 | Medio | Import dinámico para esquivar ciclo; eventos de lead/actividad acoplados | Publicación por contrato, sin imports dinámicos circulares |
| **R-05** | Contrato único de eventos persistentes (idempotencia, lease, reintentos, auditoría) sobre las colas actuales | P1 | R-03, R-04 | Alto | Existen cuatro implementaciones de cola con semántica similar | Publicar/consumir un evento de prueba con doble entrega y fallo terminal |
| **R-06** | SSE como proyección del log persistente, con catch-up y correlation ID | P1 | R-05 | Medio | `CURRENT_STATE.md`: bus SSE en memoria por proceso, no distribuido | Reconexión recupera eventos; límite por org y heartbeat conservados |
| **R-07** | Registro centralizado de adaptadores de integración por capacidad | P1 | R-02 | Alto | `inbox/send.ts` concentra credenciales y payloads de 9 proveedores | Ningún dominio construye URL de proveedor; prueba por capacidad |
| **R-08** | Credenciales, firma allowlist, reintentos y diagnóstico unificados | P1 | R-07 | Alto | Verificación de firma duplicada en Zernio/Meta/WAHA; secretos repartidos | Firma inválida rechazada en un solo punto; credencial cifrada por org |
| **R-09** | Registro de herramientas IA con `scope`, rol, Zod, dueño de dominio y degradación | P1 | R-02, R-07 | Alto | `ai/pipeline.ts` (1.057 líneas) llama directamente a inbox, catálogo, agenda y cotizador | Herramienta sin scope no se registra; acción inválida degrada a `reply`/`none` |
| **R-10** | Auditoría de toda acción de IA y unificación con el registro MCP | P1 | R-09 | Medio | MCP ya audita; agente in-process no con la misma granularidad | Una fila de auditoría por invocación con correlation ID y motivo |
| **R-11** | Endurecer aislamiento multiempresa en BD (FK compuestas/RLS según decisión) | P1 | R-02 | Alto | `DATABASE_SCHEMA.md`: sin RLS; FKs por ID global no garantizan mismo tenant | Prueba con dos organizaciones: un tenant no ve ni vincula datos del otro |
| **R-13** | Unique por grano lógico en `google_ads_metric` y upsert atómico | P1 | — | Medio | SELECT `FOR UPDATE` sin fila previa no bloquea inserciones concurrentes | Doble POST concurrente produce una sola fila |
| **R-14** | Unique de membresía `(organization_id,user_id)` y lead principal por contacto | P2 | — | Medio | Sin constraint de unicidad en `member` ni en `lead.is_primary` | Decisión de negocio + validación en prueba de concurrencia |
| **R-15** | Una sola definición de métricas para dashboard y comercial | P2 | R-02 | Medio | `dashboard/query.ts`, `dashboard/metrics.ts`, `metrics/compute.ts`, `commercial/query.ts` | `critical-audit-db` pasa y una sola fuente de fórmulas |
| **R-16** | Correlación y diagnóstico uniformes en servicios de dominio | P2 | R-05 | Bajo | Ya existe `x-correlation-id` en API; no en todas las colas | Un ID de diagnóstico por operación de efecto externo |
| **R-17** | Validación multiinstancia de Lumark Connect (dos CRM + dos WordPress) | P2 | R-11 | Medio | `docs/PENDIENTES.md`: bloqueo de verificación | Prueba con dos tenants sin cruce de inventario/credenciales |
| **R-18** | Dividir clientes de UI sobredimensionados (catálogo, pipeline, contactos) | P3 | R-02 | Medio | 1.622 / 1.179 / 1.090 líneas en `MODULE_DEPENDENCIES.md` | Componentes con una responsabilidad; gates y E2E visual verde |

## Secuencia sugerida

```mermaid
flowchart LR
  R01[R-01 test arquitectura] --> R02[R-02 contratos]
  R02 --> R03[R-03 ciclo inbox]
  R02 --> R04[R-04 ciclo automatización]
  R03 --> R05[R-05 eventos persistentes]
  R04 --> R05
  R05 --> R06[R-06 SSE proyectada]
  R02 --> R07[R-07 registry integraciones]
  R07 --> R08[R-08 firma y secretos]
  R02 --> R09[R-09 tools IA]
  R07 --> R09
  R09 --> R10[R-10 auditoría IA]
  R02 --> R11[R-11 tenant en BD]
  R11 --> R17[R-17 multiinstancia]
  R02 --> R15[R-15 métricas]
  R05 --> R16[R-16 correlación]
  R02 --> R18[R-18 UI]
  R12[R-12 estado catálogo] --> R11
  R13[R-13 métricas Google Ads] --> R15
  R14[R-14 unicidades] --> R11
```

## Reglas de ejecución

1. Ninguna iniciativa se implementa sin su `specs/NNN-*/spec.md`, plan y tasks ordenadas por dependencia. Los spec escritos a posteriori se marcan como documentación, no como diseño previo (`specs/README.md`).
2. Las iniciativas P0 van primero y pueden ejecutarse en paralelo solo si no comparten archivos; R-03 y R-04 requieren R-02 cerrado.
3. Los cambios de BD se rigen por la regla del repositorio: `schema.ts` → `db:generate` → revisión SQL → journal → `db:guard`. Sin `DROP` reconstructivo sobre datos vivos.
4. R-12 y R-13 son correcciones de integridad: requieren decisión previa en `DECISIONS.md` y verificación en base de prueba antes de tocar producción.
5. Un P1 que toque envío a clientes, proveedores o LLM se considera de riesgo alto: se prueba primero en entorno con `wa-mock`/`ai-mock` y luego en vivo con diligencia; nunca se activa solo por bandera sin verificación.
6. Estado y avance de estas iniciativas se registran en `docs/PROGRESS.md`; la deuda que motivó cada una, en `docs/TECHNICAL_DEBT.md`.
