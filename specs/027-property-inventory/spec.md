# 027 — Inventario inmobiliario: inmueble y publicación

**Estado:** primer slice backend del inventario; contrato acordado en `COORDINACION/00-contratos.md`.

## Problema

El CRM contiene productos de catálogo, pero aún no tiene persistencia para inmuebles. El prototipo inmobiliario necesita una API real que distinga el inmueble físico de las ofertas comerciales y permita mantener publicaciones simultáneas de venta y renta.

## Decisiones

- `propiedad` modela el inmueble físico; `publicacion_propiedad` modela una oferta de venta o renta con precio, moneda y estado propios.
- Una misma propiedad puede tener a la vez una publicación abierta de venta y otra de renta; no se fusionan las dos ofertas ni se convierten productos del catálogo en inmuebles.
- Dinero se almacena como centavos enteros con `MXN|USD`; medidas físicas son opcionales y no se inventan.
- Toda fila lleva `organization_id`; listados y escrituras derivan el tenant de la sesión, usan `scoped()` y ocultan recursos ajenos con `404`.
- Better Auth `owner/admin` equivale a `administrador`; `member` equivale a `asesor`. En este primer slice solo administración crea/edita; asesor consulta publicaciones activas. El acceso de edición por asignación se habilitará después de implementar el historial de asignaciones.
- La publicación inicial creada con la propiedad, y cada oferta añadida, queda en `borrador`; el CRUD no cambia el estado. Las transiciones/historial viven en `specs/028-property-lifecycle`.
- La migración es aditiva. No altera tablas de catálogo, leads, agenda, proyectos ni historial existente.

## Historias

### US1 — Consultar inventario del tenant

Como administrador o asesor autorizado, quiero listar las propiedades y publicaciones de mi organización para consultar el inventario inmobiliario real.

**Aceptación:** las consultas aplican organización; asesor solo ve publicaciones activas; filtros opcionales no permiten ampliar el tenant; publicación de venta y renta aparecen separadas.

### US2 — Registrar un inmueble y su oferta inicial

Como administrador, quiero crear en una operación el inmueble físico y su primera publicación para mantener sus características separadas del precio/estado comercial.

**Aceptación:** validación Zod, código único por organización, dinero entero no negativo, moneda explícita, alta transaccional y publicación inicial en borrador. `POST /api/propiedades/:id/publicaciones` añade una oferta independiente de la otra operación; se rechaza una segunda publicación abierta del mismo tipo.

### US3 — Consultar y editar el inmueble

Como administrador, quiero consultar una propiedad y corregir sus características físicas sin reescribir sus publicaciones.

**Aceptación:** lectura/edición dentro del tenant, `404` uniforme para ID ajeno/no existente y PATCH parcial que no modifica estado ni precio de una publicación.

## Fuera de alcance de este slice

Fotos privadas, titulares, asignaciones históricas, etiquetas, leads, visitas, contratos, expedientes, mapas y conexión final del UI quedan para slices siguientes. Las transiciones de estado están en `specs/028-property-lifecycle`. No se crean datos semilla ficticios en la base del cliente.

## Verificación

- Tests de esquemas de entrada, políticas de rol, tenant y paralelismo venta/renta.
- Migración `0095` idempotente, `pnpm db:guard`, aplicación en la base local y verificación del nuevo esquema.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` y `pnpm build`.
