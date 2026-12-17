# Lumark Connect 2.7.0

Plugin de WordPress que publica los productos o propiedades autorizados de Lumark CRM.
Cada instancia se conecta con la **clave de conexión de su dueño**, que incluye la URL del CRM y limita el inventario a lo autorizado por ese dueño.

## Requisitos

- WordPress 6.4 o superior.
- PHP 8.1 o superior.
- CRM con Lumark Connect y una integración activa.

## Flujo de conexión

1. En el CRM: Configuración → Integration Hub → Conexión a WordPress → Conectar sitio web.
2. Descargar el ZIP e instalarlo en WordPress.
3. En WordPress: Conexión a WordPress → Conexión → pegar la clave → Conectar inventario.
4. Repite con cada instancia cuyo dueño te haya autorizado.
5. Marca en el panel qué catálogos quieres mostrar en tu sitio.
6. El plugin descubre permisos y campos de cada instancia, registra sus webhooks y sincroniza cada catálogo por separado.
7. Usa el mismo shortcode `[lumark_inventory]` para mostrar en conjunto los catálogos seleccionados.

## Handshake

`GET {crm}/api/connect/v1/integrations` con header `X-API-Key` devuelve:
protocolo, versión API, identidad del CRM, permisos concedidos, campos
públicos, eventos, endpoints y capabilities. El plugin no pide al usuario
configurar endpoints, headers ni secretos de firma.

## Sincronización y fuente de datos

- Lumark CRM es la fuente principal de precios, imágenes, características, estado y disponibilidad. WordPress no modifica estos datos.
- Contrato REST `/api/connect/v1` con protocolo 1.2.0; el handshake descubre versión, permisos, campos, endpoints y capabilities.
- WP-Cron periódico con intervalo configurable. Las páginas públicas renderizan el caché local y nunca llaman al CRM.
- Después de la instantánea inicial, usa `updatedAfter` para sincronizar cambios incrementales y eliminar IDs que dejaron de estar autorizados.
- Ejecuta una instantánea autoritativa diaria y otra al recibir eventos firmados: también retira productos borrados o despublicados que ya no aparecen en un delta.
- Paginación de 100 elementos y hasta 100 páginas; los cambios se combinan por el ID exacto del CRM, sin renumerarlos.
- Si falla la red, conserva la última caché utilizable y aplica reintentos con backoff. Las claves revocadas o los permisos retirados eliminan el caché de esa conexión.
- Desmarcar un catálogo lo oculta del frontend sin desconectarlo; revocar una clave en su CRM elimina solo esa instancia.

## Seguridad

- Las API Keys se almacenan cifradas en WordPress y cada instancia las verifica en el CRM.
- Webhooks con HMAC-SHA256, timestamp (segundos o ms), deduplicación y anti-replay.
- Registro automático de webhook con evento de prueba firmado.
- Permisos efectivos = concedidos por CRM ∩ habilitados en WordPress.
- Campos privados (costos, comisiones, propietarios, documentos) nunca se sincronizan.
- El dueño del CRM concede «Crear prospectos» en el Integration Hub y el administrador de WordPress puede habilitarlo localmente en Permisos y campos; no permite editar propiedades.
- El formulario envía datos al CRM desde el servidor de WordPress, por HTTPS y sin exponer la API Key al navegador.
- Honeypot, tiempo mínimo de llenado y límite por IP pseudonimizada reducen spam; no se registra la IP en claro.
- Nombre y al menos un dato de contacto son obligatorios, junto con mensaje y consentimiento. La URL de privacidad se toma de la página de privacidad configurada en WordPress.
- El CRM vuelve a comprobar que la ficha siga publicada para esa integración, deduplica por teléfono/correo, actualiza la identidad, crea/reutiliza la oportunidad y registra `wordpress.lead.request.received`.

## Catálogo, diseño y fichas

- Shortcodes compatibles: `[lumark_inventory]` y `[lumark_property id="..."]`; los IDs y rutas anteriores se conservan.
- En **Diseño** hay una vista previa de fichas reales sincronizadas y controles de escritorio, tablet y móvil.
- Se pueden ajustar columnas, breakpoints, ancho máximo, espaciado, padding, bordes, radios, sombras, tipografías, colores y proporción de imagen.
- «Heredar estilos del tema activo» usa tipografía y tokens del tema; «Usar estilos personalizados» aplica los controles seleccionados.
- Todas las reglas CSS, incluidas las personalizadas, se limitan al contenedor `.lumark-root`.
- Las fichas incorporan galería, precio, ubicación, características, disponibilidad y formulario de consulta, únicamente con datos sincronizados del CRM.
- Las imágenes usan `loading`, `fetchpriority`, `decoding` y `sizes` para priorizar la imagen de detalle y diferir miniaturas.

## Shortcodes

```
[lumark_inventory]
[lumark_inventory operation="venta"]
[lumark_inventory featured="true" limit="6"]
[lumark_inventory columns="3" filters="true"]
[lumark_inventory tipo="producto" categoria="Servicios profesionales"]
[lumark_inventory tipo="inmueble" categoria="Casa"]
[lumark_property id="cat_..."]
```

## Registro de cambios

### 2.6.1
- Añade paletas rápidas (Lumark clásico, Océano y Olivo) que rellenan los colores configurables del inventario.
- Sincroniza cada paleta con los selectores HEX y elimina el separador bajo las pestañas del panel.

### 2.7.0
- Muestra Conexión a WordPress como una configuración del Integration Hub, sin cambiar identificadores ni shortcodes existentes.
- Añade contrato incremental 1.2.0, reconciliación de propiedades retiradas y caché local con backoff.
- Añade controles de presentación responsive, herencia de estilos del tema, vista previa y CSS aislado en `.lumark-root`.
- Añade formulario de prospectos con consentimiento, validaciones, antispam e identidad unificada del CRM.

### 2.6.0
- Permite conectar varias instancias con la clave autorizada de cada dueño y elegir qué catálogos publicar desde el panel.
- Combina los catálogos seleccionados en el shortcode existente y mantiene sincronización, permisos y webhooks aislados por instancia.

### 2.5.4
- Simplifica la pestaña Diseño: conserva sus controles y elimina la vista previa de tarjetas.
- Permite configurar de forma independiente el color del texto del botón de contacto.

### 2.5.3
- Muestra recámaras y baños con iconos en las tarjetas de propiedades.

### 2.5.2
- Permite elegir el color del texto, el color de los títulos y la tipografía de los títulos.

### 2.5.1
- Usa Poppins en los títulos del inventario y las fichas de propiedades.

### 2.5.0
- Carrusel de fotografías directamente en las tarjetas de inventario, con avance cada 3 segundos, flechas y gesto táctil.
- Tarjetas de propiedades con ubicación, precio, operación, tipo, financiamiento y características.
- El botón de contacto abre WhatsApp con un mensaje del inmueble; número configurable en la pestaña WhatsApp.
- Rediseño de controles de colores, tipografías y medidas con vista previa inmediata.

### 2.4.0
- Tarjetas de producto y propiedad con imagen, categoría, precio y contenido ordenado.
- Ficha dentro de WordPress con carrusel de fotos accesible, miniaturas y navegación por teclado.
- Placeholders visuales para artículos sin fotos y diseño adaptable a móvil.

### 2.3.0
- Rediseña las tarjetas para mostrar inventarios de productos y propiedades con alturas consistentes.
- Añade fichas individuales organizadas y un carrusel de fotos con controles accesibles.
- Muestra placeholders claros cuando un registro no tiene imágenes.

### 2.2.2
- Añade el botón para guardar permisos, campos de tarjetas y fichas.

### 2.2.1
- Muestra la fotografía principal en las tarjetas por defecto y actualiza instalaciones existentes.
- Convierte las URLs de fotos del CRM a URLs absolutas utilizables desde WordPress.

### 2.2.0
- Publicación configurable por tipo de inventario, categoría y productos seleccionados desde el CRM.
- Shortcodes con filtros adicionales por inventario y categoría.
- El catálogo CRM permite asignar categorías a productos.
- Los cambios de publicación notifican al sitio para aplicar las reglas nuevas.

### 2.1.2
- Muestra la organización CRM de origen para detectar conexiones al negocio equivocado.

### 2.1.1
- Corrige un error fatal al cerrar una sincronización exitosa.

### 2.1.0
- Conexión con una sola clave que incluye la URL del CRM.

### 2.0.0
- Conexión con una sola clave y handshake con descubrimiento automático.
- Registro automático y verificado de webhooks.
- Sincronización con WP-Cron, paginación completa y almacenamiento local.
- Panel progresivo: bienvenida, 8 secciones, vista previa y generador visual.
- Permisos efectivos y campos con identificadores exactos de la API.
- URLs amigables `/propiedad-lumark/{id}/`, SEO y Open Graph.
- Cifrado del secreto de webhook y deduplicación reforzada.

### 1.0.0
- Primera versión.
