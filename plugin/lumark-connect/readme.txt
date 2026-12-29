# WordPress Panel CRM 3.4.0

Un solo plugin de WordPress para publicar inventario autorizado y mostrar el panel individual de Lumark CRM. Conserva los shortcodes y la compatibilidad de WordPress Connect.

## Requisitos

- WordPress 6.4 o superior.
- PHP 8.1 o superior.
- CRM con WordPress Panel CRM y un sitio activo.

## Flujo de conexión

1. En el CRM: Ajustes → Conexiones → WordPress Panel CRM → conecta el sitio y genera una clave.
2. Descargar el ZIP e instalarlo en WordPress.
3. En WordPress: Panel CRM → pega la clave → Conectar.
4. Repite con cada instancia cuyo dueño te haya autorizado.
5. En Inicio pulsa «Crear página» en el catálogo, el formulario o el panel para tu equipo, revísala y publícala.
6. El plugin descubre permisos y campos de cada instancia, registra sus webhooks y sincroniza cada catálogo por separado.
7. Si prefieres ponerlos en una página que ya tienes, usa `[lumark_inventory]` para mostrar inventario, `[lumark_lead_form]` para recibir solicitudes y `[wppc_panel]` (o `[lumark_panel]`) para mostrar el panel de la cuenta WordPress vinculada.

Las claves `lmk1.…` anteriores siguen habilitando el inventario. Una clave personal `lmkp1.…` puede conectar en un solo paso el inventario autorizado y el panel del usuario que la generó.

## Handshake

`GET {crm}/api/connect/v1/integrations` con header `X-API-Key` devuelve:
protocolo, versión API, identidad del CRM, permisos concedidos, campos
públicos, eventos, endpoints y capabilities. El plugin no pide al usuario
configurar endpoints, headers ni secretos de firma.

## Sincronización

- WP-Cron periódico con intervalo configurable.
- Sincronización manual y por webhook, aislada por instancia (vía `wp_schedule_single_event`).
- Paginación completa (100 por página) y sustitución atómica del inventario.
- El frontend renderiza desde datos locales: ninguna visita pública consulta al CRM.
- Desmarcar un catálogo lo oculta del frontend sin desconectarlo; revocar una clave en su CRM elimina solo esa instancia.

## Seguridad

- Las API Keys se almacenan cifradas en WordPress y cada instancia las verifica en el CRM.
- Webhooks con HMAC-SHA256, timestamp (segundos o ms), deduplicación y anti-replay.
- Registro automático de webhook con evento de prueba firmado.
- Permisos efectivos = concedidos por CRM ∩ habilitados en WordPress.
- El formulario público incluye trampa contra bots y límite de envíos por visitante; la clave nunca llega al navegador.
- Campos privados (costos, comisiones, propietarios, documentos) nunca se sincronizan.

## Shortcodes

```
[lumark_inventory]
[lumark_inventory operation="venta"]
[lumark_inventory featured="true" limit="6"]
[lumark_inventory columns="3" filters="true"]
[lumark_inventory tipo="producto" categoria="Servicios profesionales"]
[lumark_inventory tipo="inmueble" categoria="Casa"]
[lumark_property id="cat_..."]
[lumark_lead_form]
[lumark_panel]
```

## Acceso individual

`[wppc_panel]` y su alias `[lumark_panel]` muestran el panel completo (resumen, prospectos, inventario, tareas, contratos y, para administradores, finanzas) del usuario WordPress que inició sesión y vinculó su clave personal. El administrador también lo ve en la pestaña Panel CRM del plugin. Los botones «Nuevo prospecto», «Nueva tarea» y «Nueva oferta» guardan directamente en el CRM; editar abre el CRM.

1. Cada persona inicia sesión en el CRM y genera su propia clave `lmkp1.…` en Ajustes → Conexiones → WordPress Panel CRM.
2. En la página privada de WordPress, el usuario inicia sesión con su cuenta WordPress, pega la clave en el shortcode y la vincula.
3. La clave se cifra en el metadato privado de ese usuario WordPress; no se guarda en una opción compartida del sitio.
4. El shortcode envía la clave al endpoint de panel; los asesores ven registros asignados y los administradores ven la organización y las finanzas.
5. La clave también funciona como credencial del sitio para leer inventario y enviar las solicitudes del formulario. WordPress nunca solicita, recibe ni almacena contraseñas del CRM.

## Formularios y altas

1. En el CRM: Ajustes → Conexiones → WordPress Panel CRM → activa «Recibir datos desde WordPress» en el sitio. Los sitios nuevos ya lo traen activado.
2. En WordPress: Panel CRM → Formularios. Elige título, responsable y campos, y guarda.
3. Inserta `[lumark_lead_form]` en una página. El mismo formulario aparece en la ficha de cada propiedad si dejas activado «Mostrarlo en cada propiedad».
4. Cada solicitud crea el prospecto en el CRM. Si el teléfono ya existe, se agrega como nota a ese cliente.

## Registro de cambios

### 3.4.0
- Retira las ofertas del panel: el CRM ya no tiene ese módulo. La sección se llama Contratos.

### 3.3.0
- El formulario dice de qué campaña llegó cada prospecto (UTM e identificadores de clic). Recuerda la campaña mientras la pestaña sigue abierta; con permiso de cookies, 90 días (`ArveoOrigen.permitir()`).

### 3.2.0
- Los botones del panel crean prospectos, tareas y ofertas en el CRM.
- Añade el formulario público `[lumark_lead_form]` y su configuración en la sección Formularios.
- Rediseña el catálogo y la ficha: buscador, filtros, orden, paginación, propiedades relacionadas y diseño para teléfono.
- Nueva paleta «Arveo · negro y dorado», usada por defecto. Los colores personalizados se conservan.
- Simplifica el menú de WordPress: de diez pestañas a cinco (Inicio, Panel CRM, Propiedades, Apariencia y Conexión).
- Inicio guía la puesta en marcha y crea las páginas con un clic; sustituye al generador de shortcodes. Los shortcodes y configuraciones guardadas siguen funcionando.
- Corrige el precio del catálogo, que salía multiplicado por cien, y el filtro por operación.
- Requiere la versión del CRM publicada junto con este plugin.

### 3.1.0
- Muestra el panel completo del CRM en la pestaña Panel CRM y en `[wppc_panel]`: resumen, prospectos, inventario, tareas, ofertas, finanzas y conexión.
- Añade búsqueda, filtros, exportación de prospectos, tema oscuro y diseño para teléfono.
- Desvincular la clave del panel ya no interrumpe la publicación del inventario cuando ambos usan la misma clave.
- Requiere la versión del CRM publicada junto con este plugin.

### 3.0.0
- Unifica el panel CRM individual y la publicación de inventario en un solo plugin.
- Acepta claves personales `lmkp1.…` para panel por usuario y lectura del inventario; conserva claves de integración `lmk1.…`.
- Añade los shortcodes `[wppc_panel]` y `[lumark_panel]`.

### 2.7.0
- Cambia el nombre visible del plugin a WordPress Connect y conserva el slug/protocolo existente para las instalaciones actuales.
- Mantiene la conexión segura por instancia y las reglas de publicación vigentes.

### 2.6.1
- Añade paletas rápidas (Lumark clásico, Océano y Olivo) que rellenan los colores configurables del inventario.
- Sincroniza cada paleta con los selectores HEX y elimina el separador bajo las pestañas del panel.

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
