# Arquitectura objetivo: Next.js + Hono en Vercel

Este diagrama describe una arquitectura objetivo para desplegar la aplicación en
Vercel. No sustituye la arquitectura actual documentada en
[`arquitectura-actualizada.md`](./arquitectura-actualizada.md).

## Vista de arquitectura

```mermaid
flowchart TB
  USER[Usuario web]
  GH[GitHub repository]
  ACTIONS[GitHub Actions\nCI: lint · typecheck · test · build]

  subgraph VERCEL[Vercel]
    EDGE[Vercel Edge / CDN]
    NEXT[Next.js\nApp Router + React]
    HONO[Hono\nAPI routes / RPC]
    WEBHOOKS[Webhook handlers\nStripe + Clerk]
  end

  subgraph SERVICES[Servicios externos]
    CLERK[Clerk\nAuth + organizations]
    STRIPE[Stripe\nCheckout + Billing + Webhooks]
    NEON[(Neon Postgres)]
  end

  USER -->|HTTPS| EDGE
  EDGE --> NEXT
  NEXT -->|sesión / claims| CLERK
  NEXT -->|fetch interno| HONO
  HONO -->|verifica identidad| CLERK
  HONO -->|Drizzle / SQL| NEON
  NEXT -->|Checkout Portal| STRIPE
  STRIPE -->|webhook firmado| WEBHOOKS
  WEBHOOKS --> HONO
  WEBHOOKS --> NEON
  CLERK -->|webhook de usuarios y organizaciones| WEBHOOKS

  GH --> ACTIONS
  ACTIONS -->|deploy Vercel CLI / Git integration| VERCEL
  ACTIONS -->|migraciones controladas| NEON
```

## Flujo de una petición

```mermaid
sequenceDiagram
  autonumber
  participant U as Usuario
  participant N as Next.js en Vercel
  participant C as Clerk
  participant H as Hono
  participant DB as Neon Postgres

  U->>N: Solicita página o acción
  N->>C: Valida sesión / organización
  C-->>N: Claims de usuario y tenant
  N->>H: Request con identidad validada
  H->>C: Verifica token y permisos
  H->>DB: Consulta o mutación tenant-scoped
  DB-->>H: Resultado
  H-->>N: Respuesta tipada
  N-->>U: UI actualizada
```

## Flujo de pagos

```mermaid
sequenceDiagram
  participant U as Usuario
  participant N as Next.js
  participant S as Stripe
  participant W as Hono webhook
  participant DB as Neon

  U->>N: Elige plan
  N->>S: Crea Checkout Session
  S-->>U: Checkout alojado por Stripe
  S->>W: checkout.session.completed / invoice events
  W->>S: Verifica firma del webhook
  W->>DB: Actualiza subscription y estado de acceso
  W-->>S: HTTP 2xx
```

## Flujo de entrega

```mermaid
flowchart LR
  PUSH[Push / Pull request] --> CI[GitHub Actions]
  CI --> CHECKS[Lint + Typecheck + Tests + Build]
  CHECKS -->|verde| PREVIEW[Vercel Preview]
  PREVIEW --> REVIEW[Revisión]
  REVIEW -->|merge a main| PROD[Vercel Production]
  PROD --> MIGRATE[Migration step\nNeon Postgres]
  MIGRATE --> HEALTH[Health check]
  HEALTH --> LIVE[Producción activa]
```

## Límites de responsabilidad

| Componente | Responsabilidad |
|---|---|
| Next.js | UI, Server Components, páginas protegidas y composición de la aplicación |
| Hono | API HTTP, validación de entrada, autorización y casos de uso |
| Clerk | Sesiones, usuarios, organizaciones y claims de identidad |
| Neon | PostgreSQL serverless, aislamiento por `organization_id` y persistencia |
| Stripe | Checkout, suscripciones, facturas y estado de pago externo |
| GitHub Actions | Gates de calidad, build y promoción controlada |
| Vercel | CDN, funciones/serverless, previews y producción |

## Variables y secretos

- `DATABASE_URL`: conexión pooled de Neon para runtime.
- `DATABASE_URL_DIRECT`: conexión directa para migraciones, si el proveedor la requiere.
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`: clave pública de Clerk.
- `CLERK_SECRET_KEY`: verificación server-side de sesiones y webhooks.
- `STRIPE_SECRET_KEY`: creación de Checkout Sessions y consultas server-side.
- `STRIPE_WEBHOOK_SECRET`: validación de firmas de Stripe.
- `VERCEL_TOKEN`, `VERCEL_ORG_ID` y `VERCEL_PROJECT_ID`: deploy desde GitHub Actions, si no se usa integración nativa.

Los secretos deben vivir en los stores de Vercel/GitHub Secrets; nunca deben entrar
en el bundle del navegador ni en el repositorio.
