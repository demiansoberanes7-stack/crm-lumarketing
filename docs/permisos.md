# Permisos B5

La autorización se aplica después de resolver la sesión y siempre conserva el
`organizationId` de la sesión. `scoped()` sigue siendo obligatorio en cada
consulta: un permiso nunca permite cruzar tenants.

## Matriz

| Área | owner | admin | member |
| --- | --- | --- | --- |
| Expedientes, contactos, conversaciones | leer y escribir | leer y escribir | solo registros asignados |
| Catálogo | leer y escribir | leer y escribir | leer |
| Cotizaciones | leer y escribir | leer y escribir | leer y escribir |
| Contratos, finanzas, gastos, cargos, broadcasts | leer y escribir | leer y escribir | sin acceso |
| Settings | leer y escribir | leer y escribir | sin acceso |

`src/lib/auth/permissions.ts` es la fuente de verdad. `withPermission()`
devuelve `403` antes de ejecutar el handler. Para expedientes, contactos y
conversaciones, una ruta que atienda a `member` debe pasar `assigned: true` (o
un resolver que compruebe la asignación); el valor por defecto es denegar.

La prueba `tests/unit/b5-b6-regressions.test.ts` enumera las áreas sensibles y
falla si aparece una ruta autenticada sin una declaración `withPermission`,
salvo las excepciones explícitas de OAuth que no leen datos del tenant.
