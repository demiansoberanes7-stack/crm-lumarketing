# AGENTS.md — CRM Lumark / Zorro Tech

Monolito Next.js 15 (App Router) + React 19, TypeScript estricto (`strict` y `noUncheckedIndexedAccess`), PostgreSQL + Drizzle, pnpm. Una instancia = un negocio. CI y Docker usan Node 22.

- Usa `pnpm`: `packageManager` fija la versión y `pnpm-lock.yaml` es el lockfile vigente; ignorar `package-lock.json`.
- Responde en español; el dueño pide cambios de UI directos y prioriza simplicidad funcional.

## Gate obligatorio

```bash
pnpm db:guard
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Ese es el orden real de `.github/workflows/ci.yml`, con matriz `default` y `completo` (canales, agenda y Google Business apagados/encendidos). Los cuatro gates corren aunque uno falle; `db:guard` va antes y no necesita dependencias. `CLAUDE.md` y el quickstart listan `build` antes que `test`: manda CI.

- Unit: `pnpm vitest run tests/unit/<archivo>.test.ts`; watch: `pnpm test:watch`. Vitest solo incluye `tests/unit/**/*.test.ts`, entorno `node`, alias `@` → `src/`, JSX automático.
- Muchos tests unitarios leen el código fuente con `readFileSync` + `toContain`: cambiar un texto, clase o línea puede romper el test aunque la app funcione. Actualízalos con cada cambio de UI.
- E2E: `pnpm test:e2e` ejecuta los guiones de `scripts/e2e-*.mjs`. Necesitan app viva con mocks (`WA_MOCK_ENABLED=true`, wa-mock y ai-mock) y BD aislada `zorro_test`; rechazan otra BD o hosts no locales salvo `E2E_ALLOW_REMOTE=1`. `docker-compose.test.yml` levanta Postgres y la app en `127.0.0.1:3101`. `E2E_BROWSER=1` añade flujo visual en algunos guiones. `e2e-bandeja`, `e2e-permisos-asesor`, `e2e-captura-propiedad` y `e2e-credito-deudas` no usan mocks: corren en CI contra `next start`. Nunca apuntes E2E a producción.

## Migraciones y esquema

- Editar `src/lib/db/schema.ts` → `pnpm db:generate` → revisar SQL → entrada en `drizzle/meta/_journal.json` con tag único, `when` creciente y `.sql` presente → `pnpm db:guard`.
- El contenedor migra al arrancar: `node migrate.mjs && node server.js`, no en pre-deploy. `scripts/migrate.mjs` reconcilia el ledger por hash; no lo edites a mano.
- Existen guardias runtime idempotentes (`ensure*Schema()`, p. ej. `src/server/expedientes/schema.ts`, `src/server/leads/pipeline-schema.ts`) para despliegues con imagen vieja. Tabla o columna nueva = guardia nueva.
- `drizzle.config.ts` carga `DATABASE_URL` de `.env` manualmente. `.env` está gitignored.

## Reglas que no se infieren del código

- Multi-tenancy: `organization_id NOT NULL` en toda tabla de dominio y toda query pasa por `scoped()` (`src/lib/db/tenant.ts`).
- `lead.stage_id` solo se escribe en `src/server/leads/stage-history.ts`. Hay un test guard que falla si aparece otro `UPDATE`; de ahí salen también bitácora, webhooks y automatizaciones.
- `src/components/app-shell.tsx` es el único suscriptor de `/api/events`; el rail recibe `unread` por props. No abras otro `EventSource`.
- Canales extra, agenda y atribución son conectores opcionales tras bandera (`CHANNELS`, `AGENDA`, `ATRIBUCION`): apagados por defecto, superficie 404 y migración aplicada igual. CI los prueba en los dos estados.
- La identidad estable del contacto es `wa_identity` (teléfono normalizado o `bsuid:`); `phone` es opcional.
- Mocks en `src/app/api/dev/` tras `src/lib/dev-guard.ts`: 404 incondicional en producción. Sin WebSockets ni colas externas: SSE y trabajo in-process.
- Secretos cifrados en reposo con AES-256-GCM (`src/lib/crypto`), nunca en cliente ni logs. Si una feature necesita una variable nueva: placeholder `REEMPLAZA_...` en `.env` con guía inline y la variable también en la plataforma en runtime.

## Fronteras frecuentes

Guía completa en `CLAUDE.md`; principios no negociables en `.specify/memory/constitution.md`.

- IA: `src/lib/ai/`, prompts en `src/server/ai/prompts.ts`, acciones en `src/server/ai/actions.ts`.
- WhatsApp e ingesta: `src/lib/meta/` y `src/server/inbox/` (dedup, guard de sandbox, ventana de 24 h).
- UI: `src/components/` y `src/app/(app)/`; tokens de tema en `src/app/globals.css`.

## Flujo de entrega

- `main` acepta pushes directos (GitHub omite la regla de PR). No crees PR; haz commit y push solo cuando el usuario lo pida explícitamente.
- Revisa `git diff --check` y el diff antes de terminar. No hagas commits ni cambios ajenos al pedido.
