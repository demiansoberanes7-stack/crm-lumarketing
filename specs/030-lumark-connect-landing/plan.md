# Plan

1. Añadir columnas de contacto para `email`, `creditType`, `budget` y `zoneOfInterest`.
2. Crear la autenticación Lumark Connect (Bearer o `x-api-key`) sobre claves existentes.
3. Implementar `GET /api/lumark-connect/v1/properties` con el mapeo de contrato.
4. Implementar `GET /api/lumark-connect/v1/team` con el mapeo de contrato.
5. Implementar `POST /api/lumark-connect/v1/contacts` usando el caso de uso de Contactos.
6. Registrar migración, actualizar schema, tests y docs.
