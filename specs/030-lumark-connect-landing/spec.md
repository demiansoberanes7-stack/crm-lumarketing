# API Lumark Connect para la landing de Portafolio Propiedades

> Especificación escrita antes de la implementación (2026-12-15). Consume el proxy de `/Users/ghostbreakfast/Desktop/PORTAFOLIO PROPIEDADES/server/server.js`.

## Alcance

Crear bajo `/api/lumark-connect/v1/` tres endpoints para el proxy de la landing:

- `GET /properties`: inventario de propiedades/desarrollos activos.
- `GET /team`: miembros y administradores activos.
- `POST /contacts`: crea un contacto desde el formulario de la landing.

Todas requieren autenticación por API Key: `Authorization: Bearer <API_KEY>` o `x-api-key`.

## Criterios de aceptación

- Las rutas responden exactamente el envelope `{ "data": [...] }` en GET y `{ "ok": true }` en POST.
- Cada propiedad expone `id`, `title`, `subtitle`, `image`, `url`.
- Cada miembro expone `id`, `name`, `role`, `phone`, `email`, `avatar`.
- El contacto POST guarda `name`, `phone`, `email`, `creditType`, `budget`, `zoneOfInterest` y `source: "landing-grupo-eleva"`.
- Sin key válida o con permiso insuficiente: 401/403.
- El contacto nuevo aparece en el módulo de Contactos.
