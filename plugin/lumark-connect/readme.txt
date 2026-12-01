# Lumark Connect

Plugin de WordPress que publica el inventario inmobiliario de Lumark CRM.

## Requisitos

- WordPress 6.4 o superior.
- PHP 8.1 o superior.
- CRM con el módulo Lumark Connect habilitado y una integración creada.

## Instalación

1. Descarga `lumark-connect.zip` desde el CRM: Configuración → Integraciones → Lumark Connect.
2. En WordPress: Plugins → Añadir nuevo → Subir plugin.
3. Sube el ZIP y activa el plugin.
4. Abre `Lumark Connect` en el menú lateral.

## Configuración

1. **Conexión API**: pega URL base del CRM, ID de integración, API Key y API Secret.
2. **Probar conexión**: el plugin consulta `/api/connect/v1/integrations` y actualiza los permisos concedidos.
3. **Permisos de acceso**: activa únicamente los concedidos por el CRM. La escritura está bloqueada.
4. **Mapeo de campos**: elige campos, etiquetas y qué aparece en tarjetas/fichas.
5. **Webhooks**: copia la URL de recepción, regístrala en el CRM y selecciona eventos.
6. **Diseño**: ajusta colores, tipografías y CSS; usa la vista previa.
7. **Generador de shortcodes**: crea y copia el shortcode deseado.

## Shortcodes

```
[lumark_inventory]
[lumark_inventory operation="venta"]
[lumark_inventory operation="renta"]
[lumark_inventory featured="true" limit="6"]
[lumark_inventory columns="3" filters="true"]
[lumark_property id="cat_..."]
```

## Seguridad

- Las credenciales se guardan en `wp_options` y nunca se envían al navegador salvo en el campo de administración.
- Los webhooks exigen HMAC-SHA256 con `X-Lumark-Timestamp`, `X-Lumark-Signature` y deduplicación por `X-Lumark-Delivery`.
- El cliente solo ejecuta GET. No hay rutas de escritura ni borrado.
- Los campos privados del CRM (costos, comisiones, propietarios, documentos) no se solicitan ni se renderizan.

## Registro de cambios

### 1.0.0

- Primera versión: conexión API, permisos granulares, mapeo, diseño, shortcodes, webhooks y diagnóstico.
