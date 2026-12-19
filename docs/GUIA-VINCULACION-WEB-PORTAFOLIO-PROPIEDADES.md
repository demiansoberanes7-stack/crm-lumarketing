# Publicar catálogos de asesores: link, landing e iframe

Este módulo publica el inventario asignado a un asesor de tres formas, con el mismo snapshot filtrado:

1. **Link directo** `/c/<org>--<slug>`: catálogo alojado en el CRM, listo para compartir.
2. **Landing con tema** `/l/<org>--<slug-publicado>`: misma información con HTML/CSS de una carpeta de diseño, sin JavaScript del tema.
3. **Iframe externo** `/c/<org>--<slug>?embed=wlc_...`: catálogo embebido en un sitio autorizado por origen.

## 1. Configurar el catálogo

En **Ajustes → Vinculación de Web**:

- Selecciona el asesor y ajusta URL pública, títulos y presentación.
- Elige visibilidad:
  - `public`: indexable;
  - `unlisted`: accesible por link con `noindex, nofollow`;
  - `embed_only`: solo responde con un vínculo autorizado.
- En **Selección de inventario** elige todas las fichas asignadas o un subconjunto; marca destacadas y usa las flechas para fijar el orden manual. Estados archivados y fichas no disponibles nunca se publican.
- Activa **Publicar catálogo** y guarda. Cada cambio relevante incrementa `config_version` e invalida el ETag del snapshot.

## 2. Autorizar dominios y guardar la página destino

En **Dominios autorizados** escribe solo orígenes (`https://...`), uno por línea; se acepta `http://localhost` para pruebas. En **URL completa de la página destino** guarda la ruta real donde pegarás el iframe, por ejemplo:

```text
https://demiansoberanes7-stack.github.io/portafolio-propiedades/propiedades.html
```

Esa URL debe pertenecer a un origen autorizado. El botón **Abrir sitio conectado** usa siempre este valor persistido: no se deriva del origen, por lo que respeta subrutas de GitHub Pages y evita el 404 de `/propiedades.html` en la raíz. Activa `pathname_strict` si además quieres exigir la ruta exacta en el Referer.

Pulsa **Guardar y generar vínculo**. La respuesta da `embedUrl` (con el código `wlc_...`) y un iframe listo. El código completo se muestra solo al generarlo; guárdalo en el sitio externo. **Rotar vínculo** crea uno nuevo y revoca el anterior; **Revocar vínculo** lo desactiva de inmediato. El campo de expiración permite fechar la vigencia.

Errores explícitos: `401 invalid_embed_token`, `403 embed_revoked`, `409 origin_not_allowed`, `404 catalog_not_found`, `422 invalid_target_page_url` e `invalid_target_origin`.

## 3. Landing con carpeta de diseño

La carpeta se entrega como JSON con este contrato:

```json
{
  "key": "mi-tema",
  "folderRef": "web CRM",
  "manifest": {
    "version": 1,
    "name": "Mi tema",
    "entry": "index.html",
    "slots": ["branding", "properties"],
    "tokens": { "--brand": "#0a52cc" },
    "assets": ["assets/logo.png"]
  },
  "css": "body{color:var(--brand)}",
  "template": "<main data-slot=\"branding\"><h1>{{headline}}</h1></main><section data-slot=\"properties\">{{properties}}</section>"
}
```

Reglas de seguridad: se rechazan `<script>`, manejadores `on*`, `javascript:`, `vbscript:`, `data:text/html`, `eval(` y `document.write`. Se permite HTML estático con una whitelist de etiquetas/atributos y CSS sin `@import`, `url(javascript:)` ni expresiones. Los datos (`{{headline}}`, `{{subtitle}}`, `{{description}}`, `{{advisor_name}}`, `{{properties}}`, `{{whatsapp_url}}`) se inyectan como texto escapado generado por el CRM. Si el tema falla, la landing cae al diseño nativo sin romper la página.

Los temas son inmutables y versionados: publicar uno nuevo inserta `version + 1`; la asignación guarda la versión exacta, así que revertir consiste en volver a apuntar. `published_url_slug` da la URL `/l/<org>--<slug>` de la landing.

## 4. Instalar el iframe en `portafolio-propiedades`

GitHub Pages sirve archivos estáticos: no necesita Express ni `.env`. En `propiedades.html` del repo `demiansoberanes7-stack/portafolio-propiedades`, sustituye el iframe de Door por el snippet copiado del CRM:

```html
<div class="door-frame">
  <iframe src="PEGA_AQUI_LA_URL_DEL_CRM_CON_?embed=..."
          title="Catálogo de Efraín Hipólito | Lumark"
          loading="lazy"
          referrerpolicy="origin"
          allow="clipboard-write"
          style="width:100%;min-height:1100px;border:0"></iframe>
</div>
<script>
(function () {
  var frame = document.querySelector('.door-frame iframe');
  var crmOrigin = 'https://crm.lumarketing.digital';
  window.addEventListener('message', function (event) {
    if (event.origin !== crmOrigin || !event.data) return;
    if (event.data.type === 'lumark:resize' && Number.isFinite(event.data.height)) {
      frame.style.height = Math.max(360, event.data.height) + 'px';
    }
  });
})();
</script>
```

`referrerpolicy="origin"` es obligatorio: el CRM compara ese origen con la allowlist. Haz commit y push a `main`; GitHub Pages reconstruye solo. Si el vínculo se rota o expira, pega la nueva URL.

## 5. Caché e invalidación

El endpoint público `/api/catalog/public/<org>/<slug>` devuelve el snapshot con `ETag` y `Cache-Control: public, max-age=60, stale-while-revalidate=300`; responde 304 a `If-None-Match`. Las rutas de administración usan `no-store`. Después de cada publicación se emite `catalog.published` por SSE y como webhook; la UI del CRM recarga su configuración al recibirlo.

## 6. Solución de problemas

| Síntoma | Revisión |
|---|---|
| 404 al abrir el sitio conectado | Confirma la URL completa guardada, incluida la subruta del repo. |
| 404 dentro del iframe | Revisa que el dominio esté en la allowlist y que `referrerpolicy="origin"` esté presente. |
| 401/403 en el iframe | Código inválido, vínculo revocado o expirado: genera uno nuevo. |
| Catálogo vacío | Revisa selección, asignación del asesor y que las fichas estén disponibles. |
| Sigue apareciendo Door | Sustituye el iframe en `propiedades.html` y haz push a Pages. |
