# Permisos B5

La autorización se aplica después de resolver la sesión y siempre conserva el
`organizationId` de la sesión. `scoped()` sigue siendo obligatorio en cada
consulta: un permiso nunca permite cruzar tenants.

## Matriz

| Área | owner | admin | member |
| --- | --- | --- | --- |
| Expedientes, contactos, conversaciones | leer y escribir | leer y escribir | solo registros asignados |
| Catálogo | leer y escribir | leer y escribir | leer; edita solo lo asignado a esa persona |
| Cotizaciones | leer y escribir | leer y escribir | solo las propias o de sus clientes |
| Contratos, finanzas, gastos, cargos, broadcasts | leer y escribir | leer y escribir | sin acceso |
| Settings: equipo, empresa, marca | leer y escribir | leer y escribir | sin acceso |
| Settings: credenciales, IA, webhooks, diagnóstico, módulos, tipo de inventario | leer y escribir | sin acceso | sin acceso |
| Ofertas, créditos, citas, tareas | leer y escribir | leer y escribir | solo registros propios o de sus clientes |
| Sucursales | leer y escribir | leer y escribir | leer |

`src/lib/auth/permissions.ts` es la fuente de verdad. `withPermission()`
devuelve `403` antes de ejecutar el handler. Para expedientes, contactos y
conversaciones, una ruta que atienda a `member` debe pasar `assigned: true` (o
un resolver que compruebe la asignación); el valor por defecto es denegar.

La prueba `tests/unit/b5-b6-regressions.test.ts` enumera las áreas sensibles y
falla si aparece una ruta autenticada sin una declaración `withPermission`,
salvo las excepciones explícitas de OAuth que no leen datos del tenant.

`src/server/auth/advisor-scope.ts` define qué es «propio» para un asesor y lo
usan listas, detalles, PDF y buscador. Una ruta nueva por id debe usar
`withOwnRecord` o `canAccess`.

## Asistente de Inicio y Copiloto

El asistente usa los mismos permisos que las pantallas. Un `member` solo
consulta y modifica los clientes que tiene asignados, y no recibe métricas del
negocio, finanzas, rentas, expedientes ni proveedores
(`ADVISOR_BLOCKED_SOURCES` en `src/server/copilot-context.ts`). Ante un nombre
ausente, repetido o que la persona no escribió, el asistente pregunta y no
cambia nada. Lo verifica `pnpm test:e2e:inicio`.
