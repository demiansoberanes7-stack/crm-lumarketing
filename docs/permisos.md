# Permisos B5

La autorización se aplica después de resolver la sesión y siempre conserva el
`organizationId` de la sesión. `scoped()` sigue siendo obligatorio en cada
consulta: un permiso nunca permite cruzar tenants.

## Matriz

| Área | owner | admin | member |
| --- | --- | --- | --- |
| Expedientes, contactos, conversaciones | leer y escribir | leer y escribir | solo registros asignados |
| Catálogo | leer y escribir | leer y escribir | leer; edita lo asignado a esa persona y lo que capturó sin asesor; en propiedades también cambia el estatus de las que no tienen asesor |
| Cotizaciones | leer y escribir | leer y escribir | solo las propias o de sus clientes |
| Contratos | leer y escribir; cargar plantillas en Word | leer y escribir; cargar plantillas en Word | los de sus clientes asignados; usa las plantillas sin cambiarlas |
| Finanzas, gastos, cargos, broadcasts | leer y escribir | leer y escribir | sin acceso |
| Balance y utilidad de cada expediente | leer y escribir | leer y escribir | sin acceso, tampoco en los expedientes propios |
| Settings: equipo, empresa, marca | leer y escribir | leer y escribir | sin acceso |
| Settings: credenciales, IA, webhooks, diagnóstico, módulos, tipo de inventario | leer y escribir | sin acceso | sin acceso |
| Ofertas, créditos, citas, tareas | leer y escribir | leer y escribir | solo registros propios o de sus clientes |
| Automatizaciones, Laboratorio, campañas de correo, cifras comerciales | leer y escribir | leer y escribir | sin acceso, tampoco a la pantalla |
| Buzón de correo del negocio | leer y escribir | leer y escribir | solo si el propietario habilita «Correo» para asesores |
| Deudas del negocio (también en el calendario) | leer y escribir | leer y escribir | sin acceso |
| Volantes de diseño libre | leer y escribir | leer y escribir | solo los que creó |
| Hojas de cálculo | leer y escribir | leer y escribir | las que creó y las compartidas con el equipo, para ver o para editar |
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

Los mensajes en vivo (`/api/events`) siguen la misma regla: un asesor solo
recibe los de sus clientes. Lo verifica `pnpm test:e2e:permisos`.

## Asistente de Inicio y Copiloto

El asistente usa los mismos permisos que las pantallas. Un `member` solo
consulta y modifica los clientes que tiene asignados, y no recibe métricas del
negocio, finanzas, rentas, expedientes ni proveedores
(`ADVISOR_BLOCKED_SOURCES` en `src/server/copilot-context.ts`). Ante un nombre
ausente, repetido o que la persona no escribió, el asistente pregunta y no
cambia nada. Lo verifica `pnpm test:e2e:inicio`.

## Cuentas y contraseñas

- Cada persona cambia la suya en Ajustes → «Mi cuenta» (`/settings/cuenta`; Ajustes se abre desde su avatar). Pide
  la actual y cierra sus demás sesiones.
- Quien la olvidó recibe una temporal desde Ajustes → Equipo. Un administrador
  solo puede ponérsela a un asesor; el propietario, a cualquiera del equipo. No
  se permite si esa persona también pertenece a otro negocio.
- Con `AUTH_SMTP_*` configurado, `/recuperar` envía un enlace por correo. Es la
  única salida para el propietario si pierde su contraseña.
- El propietario nombra administradores y también les quita el cargo. Un
  administrador puede nombrar a otro, pero no quitárselo. Nadie cambia su propio
  rol ni el del propietario.
- Al eliminar a alguien, su sesión se cierra en ese momento, también en la
  pantalla que tenga abierta. Al cambiarle el rol, su menú se actualiza solo.
- Diez intentos fallidos bloquean una cuenta diez minutos, salvo en los
  navegadores donde esa persona ya había entrado (cookie firmada `crm_device`).

## Agenda

Cada asesor tiene su propia agenda: dos pueden atender a la misma hora. Una cita
sin responsable, como las que reserva el agente, ocupa a todo el negocio.

`pnpm test:e2e:correcciones` verifica todo lo anterior contra la app.

## Actividad y sesiones

Con `AUDIT_LOG=on`, propietario y administradores ven en Ajustes → Equipo y
permisos quién hizo qué y qué equipos tienen la cuenta abierta.

- Se registra en `withAuth` (`src/server/audit/record.ts`): una ruta nueva queda
  cubierta sola. Para que además guarde el valor anterior y el nuevo, se agrega a
  `RECORDS` en `src/server/audit/targets.ts`.
- No guarda claves. Teléfonos y correos quedan con sus últimos cuatro caracteres.
- Nadie la modifica: la base rechaza cualquier cambio. Se borra sola a los 365
  días (`AUDIT_RETENTION_DAYS`).
- Un administrador no cierra la sesión del propietario ni la de otro administrador.
- Lo que hacen solos el agente de la Bandeja y las automatizaciones no aparece aquí.
- La dirección IP depende de `TRUST_PROXY_HEADERS`. No se muestra ubicación: por IP no es confiable.
