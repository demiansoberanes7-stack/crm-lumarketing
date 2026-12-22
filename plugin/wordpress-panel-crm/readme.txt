# WordPress Panel CRM 1.0.0

Plugin para mostrar el resumen de una cuenta individual del CRM ARVEO dentro de WordPress.

## Requisitos

- WordPress 6.4 o superior.
- PHP 8.1 o superior con OpenSSL.
- Una integración de sitio activa en CRM → Ajustes → Conexiones → WordPress Panel CRM.

## Instalar y configurar

1. Instala y activa `wordpress-panel-crm.zip` desde WordPress → Plugins → Añadir nuevo.
2. En el CRM, abre Ajustes → Conexiones → WordPress Panel CRM y genera una clave de acceso para tu usuario.
3. Inicia sesión en WordPress con tu cuenta personal y añade `[wppc_panel]` a una página privada del sitio.
4. En esa página, pega tu propia clave `lmkp1.…` y pulsa «Vincular mi clave».

Cada clave se liga a la cuenta CRM que la generó y se guarda cifrada en los metadatos del usuario WordPress que la vinculó. Las claves no son compartidas entre usuarios de WordPress. No se solicitan ni almacenan contraseñas del CRM.

## Alcance

- Las personas con rol `member` en el CRM ven sus propios prospectos, citas, tareas, cotizaciones y actividad asignada.
- Las personas con rol `admin` u `owner` ven el resumen de toda la organización y sus métricas financieras.
- El alcance siempre lo calcula el CRM a partir del token; WordPress no permite escoger ni elevar el rol.
- El endpoint CRM se consulta en cada carga del shortcode, de modo que revocaciones y cambios de acceso aplican de inmediato.
- La página que contiene `[wppc_panel]` no debe servirse desde una caché pública/CDN compartida; el plugin envía cabeceras no-cache, pero excluye también esa página en cualquier caché externa.

## Desconectar o revocar

El usuario puede pulsar «Desconectar» desde su panel WordPress. El plugin borra su clave local y solicita revocarla en el CRM. También puede revocarse desde Ajustes → Conexiones → WordPress Panel CRM.

Las claves vencen a los 30 días. Una clave nueva para la misma persona y sitio sustituye y revoca la anterior.

## Shortcode

```
[wppc_panel]
```

El shortcode requiere una sesión activa de WordPress. Los visitantes sin iniciar sesión no reciben datos del CRM.
