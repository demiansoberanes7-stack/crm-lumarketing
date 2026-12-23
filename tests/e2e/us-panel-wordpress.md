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
