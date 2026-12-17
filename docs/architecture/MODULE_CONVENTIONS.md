# Convenciones de arquitectura modular

> **Estado:** base compartida implementada en `src/modules/shared` (contratos y validación de grafo). No se movió ningún módulo de dominio ni se crearon módulos vacíos. La migración real es incremental y una carpeta `src/modules/<id>` solo existe cuando ese módulo tiene comportamiento propio.
> **Relacionado:** `TARGET_ARCHITECTURE.md`, `MODULE_DEPENDENCIES.md`, `DECISIONS.md` (D-12).

## 1. Estructura canónica de un módulo

Se crea solo cuando se migra comportamiento real:

```text
src/modules/<id>/
  manifest.ts          # defineModule({ id, dependsOn, owns })
  domain/              # entidades, value objects, reglas y puertos (puerta de datos)
  application/         # casos de uso y orquestación
  infrastructure/      # repositorios Drizzle y adaptadores externos
  presentation/        # route handlers / componentes / mappers HTTP y UI
  public.ts            # exportaciones públicas explícitas (única frontera externa)
```

No se crean carpetas vacías ni módulos "de reserva". Un módulo sin `public.ts`, sin recursos propios (`owns`) o sin al menos un caso de uso no se considera módulo.

## 2. Responsabilidades por capa

| Capa | Puede | No puede |
|---|---|---|
| `domain/` | Reglas puras, entidades, value objects, tipos de puerto (`interface ContactRepository`). | Importar Next, React, Drizzle, `fetch`, variables de entorno u otro módulo. |
| `application/` | Casos de uso, transacciones de negocio, validación de tenant, llamadas a puertos. | Construir SQL, conocer DTO HTTP o adaptadores concretos. |
| `infrastructure/` | Implementar puertos con Drizzle/PostgreSQL, clientes de proveedores, cifrado, colas. | Contener reglas de negocio ni decidir permisos. |
| `presentation/` | Route handlers, componentes, validación de entrada con Zod, mapeo a `apiError`. | Consultar tablas directamente ni reimplementar reglas del dominio. |
| `public.ts` | Re-exportar explícitamente lo que otros módulos y la app pueden usar. | Exportar entidades internas, repositorios, tablas o helpers privados. |

### Repositorios

- El puerto se declara en `domain/` (o `application/` si es orquestación) y la implementación Drizzle vive en `infrastructure/`.
- Todo método recibe `organizationId` explícito y aplica `scoped()`; las relaciones multi-parent también validan que el recurso pertenezca al tenant.
- Un repositorio no devuelve filas crudas del ORM a `presentation`; devuelve entidades/DTO de dominio.
- Un módulo jamás usa el repositorio de otro: usa su `public.ts` o un evento persistente.

### Servicios de aplicación

- Reciben un `BusinessContext` ya verificado (empresa, usuario, membresía, permisos) y no aceptan `organizationId` del body/query.
- Orquestan un caso de uso completo; si un efecto externo puede fallar, encolan antes de ejecutar.
- Devuelven resultados tipados (`ok`/error de dominio), no `Response` HTTP.

### Presentación

- El handler traduce HTTP ↔ aplicación: autentica, valida con Zod, llama al caso de uso y mapea a `apiError`.
- No importa `infrastructure/` ni tablas; si necesita un detalle de persistencia, el caso de uso debe exponerlo.
- Los componentes UI consumen la API pública de la app, no módulos internos.

## 3. Exportaciones públicas

- `public.ts` es la única entrada para otro módulo. Usa exportaciones explícitas:
  ```ts
  export { createContact } from "./application/create-contact";
  export type { ContactSummary } from "./domain/contact";
  ```
- Prohibido `export *` en `public.ts`, imports profundos (`@/modules/ventas/domain/...`) y reutilizar tablas o repositorios internos.
- `manifest.ts` declara `dependsOn` únicamente de módulos de los que se importará su `public`.
- Las dependencias transitivas no se saltan: si A necesita de C, A lo declara o pide a B una operación pública.

## 4. Reglas de dependencia

```mermaid
flowchart LR
  Presentation --> Application
  Presentation --> Domain
  Application --> Domain
  Infrastructure --> Application
  Infrastructure --> Domain
  Public --> Application
  Public --> Domain
  OtherModule[Otro módulo] -->|solo public| Public
  Shared[shared/public] -.-> Domain
  Domain -.->|nunca| OtherModule
```

- **Dentro del módulo:** `presentation → application → domain`; `infrastructure → application/domain`; `public → application/domain`. La dirección inversa está prohibida.
- **Entre módulos:** solo `otro módulo/public`, y solo si `dependsOn` lo declara. `domain` nunca importa otro módulo.
- **Shared kernel:** `src/modules/shared` contiene contratos puros (IDs, capas, validación de grafo). Se importa por `@/modules/shared` y no puede contener lógica de un dominio.
- **Ciclos:** prohibidos; `validateModuleGraph` los detecta y un test debe ejecutarlo antes de agregar módulos.
- **Un escritor por tabla:** el módulo que declara `owns` es el único que ejecuta `INSERT/UPDATE/DELETE` sobre esos recursos.

### API de validación compartida

```ts
import { defineModule, validateModuleGraph, canImport } from "@/modules/shared";

const audit = defineModule({ id: "audit", owns: ["business_audit_log"] });
const graph = validateModuleGraph([audit]); // { ok: true, graph } | errores
canImport({
  graph: graph.ok ? graph.graph : {},
  fromModule: "audit",
  fromLayer: "application",
  toModule: "shared",
  toLayer: "public",
}); // { allowed: true }
```

## 5. Compatibilidad con el repositorio actual

Mientras dura la migración conviven dos formas:

| Hoy | Destino modular |
|---|---|
| `src/server/<dominio>/*` | `domain/`, `application/`, `infrastructure/` del módulo correspondiente |
| `src/app/api/**/route.ts` | `presentation/` del módulo (o adaptador HTTP delgado) |
| `src/components/**` | `presentation/` o UI compartida de la app |
| `src/lib/auth`, `src/lib/tenant`, `src/lib/db/tenant`, `src/server/audit` | Parte del kernel transversal en ejecución: `src/lib/tenant/**`, `src/lib/auth/resource-access.ts`, `src/server/audit/service.ts` y `src/modules/shared/**` ya existen (`specs/025`, `specs/027`) |

Reglas de migración:

1. Un módulo por especificación (`specs/NNN-*`), con `manifest.ts`, `public.ts`, pruebas y gates.
2. No mover archivos en masa ni crear todos los módulos a la vez.
3. Mantener la ruta antigua como re-export temporal si hay consumidores; eliminarla en la misma spec cuando ya no se use.
4. Toda migración conserva contratos de API y pruebas existentes; los cambios de comportamiento necesitan E2E con mocks.
5. Un módulo no se declara `Hecho` hasta que `canImport` y la prueba de límites pasen con el grafo real.

## 6. Nombres

- `id` de módulo: minúsculas y guiones (`contacts`, `sales`, `google-business`).
- Archivo de caso de uso: verbo en kebab-case (`create-contact.ts`, `move-lead-stage.ts`).
- Puerto: sustantivo + `Repository`/`Gateway` (`ContactRepository`).
- Implementación: `DrizzleContactRepository`, `MetaMessageGateway`.
- Evento: `dominio.hecho` en pasado (`contact.created`, `lead.stage_changed`).

## 7. Verificación mínima

- `validateModuleGraph` sin ciclos ni dependencias desconocidas.
- `canImport` aplicado a cada frontera nueva (idealmente como test de arquitectura en CI).
- Typecheck, lint, tests y build del repositorio.
- Prueba multiempresa cuando el módulo toque datos de organización.
