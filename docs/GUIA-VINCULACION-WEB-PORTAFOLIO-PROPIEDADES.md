# Vincular el catálogo CRM con Portafolio Propiedades

Esta guía conecta el catálogo público de un asesor de Lumark con el proyecto local `DISEÑO WEB/sitio propieedades`. La web conserva su navegación y su estilo; `index.html` (sección Proyectos) y `propiedades.html` cargan el catálogo del CRM dentro de un iframe. Si no se configura un vínculo CRM, Door continúa como respaldo.

## 1. Preparar el catálogo en Lumark

1. Entra en **Ajustes → Vinculación de Web**.
2. Selecciona el asesor dueño del catálogo.
3. En **Página y marca**, ajusta el título, textos, URL corta y activa **Publicar catálogo**.
4. En **Inventario y contacto**, selecciona las propiedades/productos asignados que debe ver el asesor. Configura también su WhatsApp.
5. Pulsa **Guardar cambios**.

El catálogo muestra solo inventario disponible, asignado a ese asesor y habilitado en sus opciones de publicación.

## 2. Autorizar el origen exacto del sitio

En **Dominio público exacto**, escribe únicamente el origen:

- Producción: `https://www.grupo-eleva.mx` si ese es el dominio que carga `propiedades.html`.
- Si el sitio usa el dominio sin `www`, utiliza `https://grupo-eleva.mx` en su lugar.
- Prueba local: `http://localhost:3102` si Express sirve el sitio en el puerto 3102.

No agregues rutas como `/propiedades.html`, barra final, parámetros ni credenciales. El origen debe coincidir exactamente con el dominio visible en el navegador. Guarda y pulsa **Guardar y generar vínculo**.

El CRM genera un código nuevo y una URL de iframe de solo lectura, limitada al asesor y al origen que acabas de autorizar. La URL completa se enseña solo al generarla; guárdala en el `.env` del servidor del sitio. Para recuperarla después, usa **Rotar vínculo**: el enlace anterior dejará de funcionar.

## 3. Configurar el proyecto local

En `DISEÑO WEB/sitio propieedades/.env`, define:

```env
PORT=3102
PUBLIC_ORIGIN=http://localhost:3102
CRM_CATALOG_EMBED_URL="PEGA_AQUI_LA_URL_COPIADA_DEL_CRM"
```

Para producción, cambia `PUBLIC_ORIGIN` por el mismo origen HTTPS que autorizaste en Lumark y conserva el vínculo recién generado para ese dominio. La línea completa también se puede copiar desde la pantalla de Vinculación de Web.

El endpoint local `/catalogo-crm` valida que la URL apunte a una ficha pública `/c/...` y tenga el código de embed. Después redirige al iframe del CRM. El código es una capacidad pública de lectura, no una contraseña de acceso a Lumark. No lo publiques en logs ni lo reutilices en otro dominio; rótalo si se comparte fuera del sitio autorizado.

## 4. Arrancar y comprobar

Desde la carpeta `sitio propieedades`:

```bash
npm start
```

Abre `http://localhost:3102/propiedades.html`. La página se sirve por Express; con `CRM_CATALOG_EMBED_URL` configurada mostrará el catálogo del CRM. Sin ella, se conserva la integración Door existente.

Comprueba lo siguiente:

- El iframe carga y el asesor/marca seleccionados corresponden.
- Solo aparecen las propiedades/productos publicados y asignados a ese asesor.
- Precio, ficha y botón de WhatsApp funcionan.
- Cambiar el origen autorizado o rotar el vínculo invalida el código anterior.
- Si el CRM no responde o el enlace se revoca, el iframe muestra el estado de catálogo no disponible; Door queda como respaldo solo cuando CRM no está configurado.

## 5. Operación y solución de problemas

| Síntoma | Revisión |
|---|---|
| Sigue apareciendo Door | Revisa que `CRM_CATALOG_EMBED_URL` esté en el `.env` que lee el proceso y reinicia `npm start`. |
| CRM muestra “Catálogo no disponible” | Publica el catálogo, revisa que el slug siga vigente y genera un vínculo nuevo. |
| CRM responde 404 dentro del iframe | Verifica que `PUBLIC_ORIGIN` coincida exactamente con el origen autorizado, incluyendo `www` y puerto. |
| El catálogo carga vacío | Asigna propiedades disponibles al asesor y activa **Mostrar propiedades asignadas**. |
| El asesor cambió de sitio | Cambia el origen autorizado y rota el vínculo; actualiza la URL en `.env` y reinicia el servidor. |

Las credenciales de Door (`DOOR_API_KEY`) no participan en esta vinculación y nunca se colocan en el navegador. El sitio conserva su lógica Door para sincronizar su cache y como fallback.
