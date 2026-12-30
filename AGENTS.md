# AGENTS.md: reglas permanentes para quien modifica ARVEO CRM

Documento oficial para agentes de IA y personas. Si otro documento lo contradice, vale este;
los principios de fondo están en [la constitución](.specify/memory/constitution.md) y el mapa
detallado de «quiero cambiar X, toco Y» en [CLAUDE.md](CLAUDE.md). El repositorio es
**público**: aquí no se escriben claves, datos de clientes ni fallos de seguridad abiertos.

Responde en español. El dueño pide cambios directos y prefiere la solución simple.

## 1. Arquitectura oficial

Un solo programa Next.js 15 (App Router) con React 19, TypeScript estricto, PostgreSQL con
Drizzle, Better Auth y Zod. Una instancia atiende uno o varios negocios, separados por
`organization_id`. Las tareas de fondo corren dentro del mismo proceso y guardan su trabajo en
PostgreSQL. No hay Redis, Temporal, WebSockets ni colas externas: no los agregues.

```
src/app/            pantallas y API (route.ts)
src/components/     interfaz
src/server/         reglas del negocio, tareas de fondo e integraciones
src/lib/            código compartido entre servidor y pantallas, esquema de la base
drizzle/            migraciones, solo crecen
scripts/e2e-*.mjs   recorridos con navegador
tests/unit/         pruebas unitarias
docs/               documentación (índice en docs/MANUAL.md, sección 13)
specs/              qué se pidió y cómo se decidió, por función
```

### Una sola implementación de cada cosa

Antes de crear algo, úsalo de aquí. Una segunda versión es un choque entre agentes.

| Necesidad | Única implementación |
| --- | --- |
| Llamar a un servicio externo | `providerFetch` en `src/server/providers/fetch.ts`; el servicio se declara en `src/lib/providers/catalog.ts` |
| Llamar a una dirección que escribió un usuario | `outboundRequest` en `src/server/net/outbound-request.ts` |
| Pedirle algo a la IA | `chatJson` y `chatTextStream` en `src/lib/ai`. Antes de tocar una función con IA, lee [docs/ia-y-sistema.md](docs/ia-y-sistema.md) |
| Meta Graph | `graphRequest` en `src/lib/meta/client.ts` |
| Zernio | `zernioFetch` en `src/server/zernio/index.ts` |
| WAHA | `wahaRequest` en `src/server/waha/client.ts` |
| Google Ads, Analytics y Search Console | `googleApi` en `src/server/google/api.ts` |
| Proteger una ruta | `withAuth`, `withPermission`, `withAdmin`, `withOwner` en `src/lib/api.ts` |
| Consultar datos de un negocio | `scoped()` en `src/lib/db/tenant.ts` |
| Guardar una credencial | `encryptSecret` en `src/lib/crypto`, o `saveIntegration` |
| Recibir un webhook | persistir en `src/server/webhooks/inbound-queue.ts` y contestar; procesar después |
| Avisar a una persona | `recordEvent` con un evento de `src/lib/notifications/catalog.ts` |
| Cambiar la etapa de una oportunidad | `moveLeadToStage` en `src/server/leads/stage-history.ts` |
| Avisos en vivo en pantalla | `src/components/app-shell.tsx`, único suscriptor de `/api/events` |
| Confirmar o mostrar un problema | `confirmAction` y `showProblem` en `src/components/ui/confirm.tsx` |
| Crear un identificador | `newId` en `src/lib/db/ids.ts` |

## 2. Reglas que no se rompen

- Toda tabla de dominio lleva `organization_id NOT NULL` y toda consulta pasa por `scoped()`.
- Dinero en centavos, siempre con su moneda. No se suman monedas distintas.
- Un contacto puede no tener teléfono: su identidad es `wa_identity`.
- Las conversaciones `is_test` nunca envían mensajes reales. La excepción que lanza el envío es
  a propósito.
- Las claves se guardan cifradas (AES-256-GCM) y no salen en pantallas, registros ni respuestas:
  se enseñan sus últimos cuatro caracteres.
- `ENCRYPTION_KEY` no se cambia: lo guardado quedaría ilegible.
- Un envío no se repite solo ni cambia de proveedor solo. Un mensaje, un cobro o una venta
  duplicados son peores que un error visible.
- La falla de un servicio externo nunca detiene el arranque ni la operación del CRM.
- Los módulos opcionales van apagados tras una bandera, con su superficie en 404 y la migración
  aplicada igual. Se prueban en los dos estados.
- Los simuladores de `src/app/api/dev/` contestan 404 en producción. No los abras.

## 3. Archivos críticos

Un error aquí afecta a todo el CRM. Pide revisión, cambia lo mínimo y corre todas las pruebas.

`src/lib/db/schema.ts` · `drizzle/meta/_journal.json` · `scripts/migrate.mjs` ·
`src/instrumentation.ts` · `src/lib/api.ts` · `src/lib/auth/` · `src/lib/crypto/` ·
`src/lib/db/tenant.ts` · `src/server/webhooks/inbound-queue.ts` · `src/server/inbox/` ·
`src/server/providers/` · `src/lib/env.ts` · `.github/workflows/`

### Contratos compartidos

Quien los cambie revisa a todos los que los usan:

- `src/lib/types.ts`: lo que las rutas entregan a las pantallas.
- `src/lib/notifications/catalog.ts`: eventos y sus datos.
- `src/lib/providers/catalog.ts` y `src/lib/providers/monitor.ts`: proveedores y su estado.
- `src/config/nav.ts`: módulos, rutas y nombres.
- `/api/bot/*`, `/api/connect/*` y las rutas públicas: las usan sistemas de fuera. Solo se
  agregan campos; quitar o renombrar uno rompe el sitio web de un cliente.

## 4. Varios agentes a la vez

Más de una cuenta trabaja en este repositorio. Estas reglas evitan que un trabajo pise a otro.

1. **Antes de empezar:** `git fetch origin main`, lee las propuestas abiertas y los últimos
   commits de los archivos que vas a tocar. Si otra propuesta abierta toca lo mismo, no la
   dupliques: espera o coordínate con quien la abrió.
2. **Un tema, una rama, una propuesta.** Las ramas se llaman `claude/<tema>` o `trabajo/<tema>`.
   No edites, rebases ni fuerces una rama ajena.
3. **Cada quien, su módulo.** Un módulo es su carpeta en `src/server/`, sus pantallas y sus
   pruebas. Lo compartido (sección 3) se toca en una propuesta pequeña y propia.
4. **Commits pequeños** que digan qué y por qué. Nada de cambios ajenos al pedido.
5. **`main` solo recibe propuestas** con la rama al día y las tres revisiones en verde. Unir a
   `main` publica en producción: lo decide el dueño.
6. **Si hay conflicto**, se conservan las dos funciones y se vuelve a probar. No gana el commit
   más nuevo por ser el más nuevo.
7. **No borres trabajo sin integrar** ni ramas de otra persona. Pregunta.
8. Al terminar, la propuesta dice qué cambió, cómo se probó, qué falta y cómo se revierte.

Archivos donde más se choca y cómo unirlos:

| Archivo | Al unir |
| --- | --- |
| `drizzle/meta/_journal.json` | Tu migración va al final con otro número y otro `when` |
| `docs/REFERENCIA.md` | Toma la de `main` y corre `pnpm docs:referencia` |
| `pnpm-lock.yaml` | Toma el de `main` y corre `pnpm install` |
| `src/lib/db/schema.ts`, `ids.ts`, `catalog.ts`, `nav.ts` | Se conservan las dos adiciones |

## 5. Base de datos

`pnpm db:generate` no funciona; las migraciones se escriben a mano. Pasos en
[el manual](docs/MANUAL.md#crear-una-migración).

- Revisa `main` **y** las propuestas abiertas antes de tomar un número.
- El `when` es mayor que el último. Con uno menor la migración se salta sin avisar.
- Solo se agrega: tablas, o columnas con valor por omisión. Borrar o renombrar va en otra
  publicación, cuando nadie lo use, con respaldo comprobado y plan para regresar.
- No edites una migración aplicada. No borres registros históricos.
- `pnpm db:guard`, luego prueba en una base vacía y en una copia con datos.
- Las migraciones se aplican al arrancar; si una falla, el CRM no abre.

## 6. Integraciones

Contratos, ficha de cada proveedor y cómo sustituirlo: [docs/integraciones.md](docs/integraciones.md).

Para agregar uno:

1. Regístralo en `src/lib/providers/catalog.ts` con su impacto, qué hacer y qué pasa si no
   contesta. Escribe su ficha en `docs/integraciones.md`.
2. Un solo archivo habla con él, con `providerFetch`. El resto del CRM usa funciones propias, no
   los nombres del proveedor.
3. Tiempo límite siempre. Reintento solo si repetir no duplica nada.
4. Prueba la credencial antes de guardarla, y distingue «clave mala» de «servicio caído».
5. Si recibe webhooks: firma comprobada, evento guardado antes de contestar y clave única.
6. Conector opcional, apagado por defecto, con simulador para las pruebas.

`tests/unit/provider-contract.test.ts` falla si alguien usa `fetch` suelto en el servidor.

## 7. Módulos

**Crear:** spec en `specs/NNN-nombre/`, carpeta en `src/server/<módulo>/`, rutas con su
envoltura de permisos, pantalla con `PageHeader`, entrada en `src/config/nav.ts`, bandera en
`src/server/features.ts` si es opcional, pruebas unitarias y un recorrido.

**Modificar:** busca quién lo usa (`git grep`), conserva el contrato y agrega la prueba que
habría fallado antes.

**Eliminar:** demuestra que nadie lo usa: importaciones, rutas, textos, pruebas, documentos,
tareas de fondo, banderas y sistemas de fuera. Escribe la prueba en la propuesta. Los datos no se
borran junto con el código.

## 8. Pruebas obligatorias

En este orden, que es el de `.github/workflows/ci.yml`:

```bash
pnpm db:guard
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

- Una prueba: `pnpm vitest run tests/unit/<archivo>.test.ts`.
- Muchas pruebas leen el código como texto: si cambias una pantalla, busca su texto en `tests/` y
  `scripts/`.
- Todo cambio de comportamiento lleva un recorrido real en `scripts/e2e-*.mjs`, agregado a
  `ci.yml`, con su camino infeliz. Corren contra `next start` y una base local; rechazan
  direcciones que no sean locales. Nunca los apuntes a producción.
- No corras `pnpm test` con las variables de los recorridos: da fallas falsas.
- No se quita, salta ni relaja una prueba para dejarla en verde.

## 9. Prohibido sin permiso escrito del dueño

- Unir a `main`, publicar o cambiar variables en el hosting.
- Borrar o modificar datos, credenciales, respaldos o esquemas de producción.
- Migraciones que quiten o cambien columnas con datos.
- `push --force`, `reset --hard` o borrar ramas ajenas.
- Mandar mensajes reales a clientes para probar.
- Agregar un servicio de paga o cambiar de proveedor en producción.

## 10. Documentación

Se actualiza en la misma propuesta que el código:

- `docs/MANUAL.md` si cambia lo que ve o hace el usuario, o cómo se opera.
- `docs/REFERENCIA.md` con `pnpm docs:referencia`. No se edita a mano.
- `docs/integraciones.md` y `docs/infraestructura.md` si tocas un proveedor o una tarea de fondo.
- `docs/ia-y-sistema.md` si cambias lo que una IA ve, hace o tiene permitido.
- `docs/BUGS.md` cuando corriges o encuentras algo que se puede publicar.
- `.env.example` con cada variable nueva, su explicación y `REEMPLAZA_...`, nunca un valor real.
