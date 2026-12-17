# Plan

1. Centralizar identidad y empresa activa (`BusinessContext`) y rechazar el tenant del cliente.
2. Centralizar autorización por permiso/propiedad/rol sin tocar `PERMISSION_MATRIX`.
3. Aplicar wrappers a las rutas de contactos, conversaciones y pipelines conservando contratos.
4. Definir contratos y validación de grafo del shared kernel, además de las convenciones de módulo.
5. Migrar una primera rebanada de contactos como prueba del patrón; cerrar R-01/R-02 con tests de límites reales.
