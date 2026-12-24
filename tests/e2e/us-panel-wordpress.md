# E2E — Panel CRM dentro de WordPress

Guion de comportamiento observable del plugin `plugin/lumark-connect`. Automatizado en
`scripts/e2e-wordpress-panel.mjs` (`pnpm test:e2e:wordpress-panel`), que sale distinto de cero si algo falla.

**Preparación**: app en `http://localhost:3101` con una BD de pruebas **vacía**, `ALLOW_SIGNUP=true` y los mocks de
WhatsApp. Sin `WP_BASE_URL` solo corre US1. Para el navegador hace falta un WordPress local con el plugin activo y:

| Variable | Valor |
|---|---|
| `WP_BASE_URL` | URL local de WordPress |
| `WP_USER` / `WP_PASSWORD` | administrador (por defecto `admin` / `admin`) |
| `WP_PANEL_PAGE` | ruta de una página con `[wppc_panel]`; sin ella se omite US3 |
| `WP_CATALOG_PAGE` | ruta de una página con `[lumark_inventory]`; sin ella se omite US5 |
| `WP_FORM_PAGE` | ruta de una página con `[lumark_lead_form]` |
| `WP_ADVISOR` / `WP_ADVISOR_PASSWORD` | usuario sin permisos de administración (por defecto `maria` / `maria`) |
| `SCREENSHOT_DIR` | carpeta opcional para las capturas |

## US1 — La clave decide qué datos salen del CRM

1. Con la clave del propietario, `GET /api/connect/v1/panel` trae prospectos, citas, ofertas, tareas y finanzas de toda la organización.
2. Con la clave de una asesora trae solo lo asignado a ella, sin finanzas ni nombres de otros asesores.
3. Las características privadas de una propiedad nunca salen. Una clave falsa recibe 401.

## US2 — El administrador ve el panel en la pestaña «Panel CRM»

1. Conecta la clave y abre la pestaña: aparecen el menú, el saludo y los datos reales.
2. Recorre cada sección; en Prospectos pagina, busca sin acentos y exporta un CSV con las fórmulas neutralizadas.
3. Sincroniza el inventario y vuelve a Conexión.
4. Desvincula su clave: el panel la vuelve a pedir y la publicación del inventario sigue activa.
5. Una clave inválida muestra un error y no rompe la pantalla.

## US3 — La asesora entra desde una página del sitio

1. Sin sesión de WordPress la página solo invita a iniciar sesión.
2. Con su clave ve «Mis datos», sin Finanzas ni registros ajenos.
3. En teléfono no hay desbordamiento y el menú navega.

## US6 — El menú del plugin guía la puesta en marcha

1. Inicio muestra los pasos listos y pendientes; «Crear página» deja un borrador y «Publicar» lo hace visible.
2. Propiedades busca sin acentos. Apariencia guarda colores, información visible y WhatsApp juntos.
3. Un permiso apagado en Conexión bloquea su casilla en Apariencia y no borra lo elegido.
4. Las direcciones de las pestañas anteriores abren la sección que las sustituye. Todo cabe en teléfono.

## US4 — Los botones y el formulario guardan en el CRM

1. Desde el panel se crean un prospecto, una tarea y una oferta, y aparecen al volver a cargar la sección.
2. Un teléfono repetido muestra el error dentro del diálogo y conserva lo escrito.
3. Con «Recibir datos desde WordPress» apagado, el CRM rechaza las altas con 403.
4. El formulario público crea el prospecto con su propiedad de interés; si el teléfono ya existe, solo agrega una nota y no cambia los datos del cliente.

## US5 — El visitante recorre el catálogo

1. Las tarjetas muestran el precio en pesos y nunca datos internos.
2. Filtra por operación con acento, limpia los filtros y abre una ficha.
3. La ficha muestra el formulario con la propiedad ya elegida y no trae avisos de PHP.
4. En teléfono no hay desbordamiento.
