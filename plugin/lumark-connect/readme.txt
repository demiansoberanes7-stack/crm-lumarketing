# Lumark Connect 2.1.1

Plugin de WordPress que publica el inventario inmobiliario de Lumark CRM.
La conexión requiere únicamente **una clave de conexión** que incluye la URL del CRM.

## Requisitos

- WordPress 6.4 o superior.
- PHP 8.1 o superior.
- CRM con Lumark Connect y una integración activa.

## Flujo de conexión

1. En el CRM: Configuración → Integraciones → WordPress → Lumark Connect → Conectar sitio web.
2. Descargar el ZIP e instalarlo en WordPress.
3. En WordPress: Lumark Connect → pegar la clave de conexión → Conectar.
4. El plugin descubre permisos, campos y endpoints; registra el webhook y sincroniza.
5. Diseñar el inventario, generar el shortcode y publicarlo.

## Handshake

`GET {crm}/api/connect/v1/integrations` con header `X-API-Key` devuelve:
protocolo, versión API, identidad del CRM, permisos concedidos, campos
públicos, eventos, endpoints y capabilities. El plugin no pide al usuario
configurar endpoints, headers ni secretos de firma.

## Sincronización

- WP-Cron periódico con intervalo configurable.
- Sincronización manual y por webhook (vía `wp_schedule_single_event`).
- Paginación completa (100 por página) y sustitución atómica del inventario.
- El frontend renderiza desde datos locales: ninguna visita pública consulta al CRM.

## Seguridad

- API Key hasheada en el CRM; verificada en cada solicitud.
- Webhooks con HMAC-SHA256, timestamp (segundos o ms), deduplicación y anti-replay.
- Registro automático de webhook con evento de prueba firmado.
- Permisos efectivos = concedidos por CRM ∩ habilitados en WordPress.
- Campos privados (costos, comisiones, propietarios, documentos) nunca se sincronizan.

## Shortcodes

```
[lumark_inventory]
[lumark_inventory operation="venta"]
[lumark_inventory featured="true" limit="6"]
[lumark_inventory columns="3" filters="true"]
[lumark_property id="cat_..."]
```

## Registro de cambios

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
