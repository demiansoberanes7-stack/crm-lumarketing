# Plan

1. Inventariar funciones, consumidores, efectos y contratos actuales de `src/server/contacts.ts`.
2. Mover reglas puras y lecturas al dominio/infraestructura del módulo; dejar el adaptador temporal.
3. Definir puertos y DTO, luego migrar escrituras y casos de uso con `BusinessContext` y permisos.
4. Convertir los handlers de contactos en presentación delgada y rewirear consumidores a `public.ts`.
5. Agregar pruebas de límites, escrituras y regresión; eliminar el adaptador; pasar gates.
