# Tareas

- [x] Inventario de consumidores, contratos y efectos secundarios.
- [x] `manifest.ts`, reglas de dominio, repositorio de lectura, servicio de lectura con `BusinessContext` y `public.ts`.
- [x] `src/server/contacts.ts` como adaptador: lecturas reexportadas y reglas de dominio usadas en alta/actualización.
- [x] Rutas de detalle y adjuntos usando `getContactForActor`.
- [x] Tests de reglas de dominio y lectura autorizada; gates verdes de la primera rebanada.
- [x] Puertos y DTO de dominio; `domain/` sin imports de proveedores; `public.ts` sin filas ORM.
      `domain/{phone,medium,contact-record,ports}.ts`; `lib/contact-medium`, `lib/contact-creation-validation`
      y `lib/meta/client` reexportan el dominio (fuente única); `contact-rules.ts` importa solo de `domain`.
- [x] Repositorio de escritura y casos de uso `create/update/delete/addNote/serialize/list/import`.
      Además: `get-contact-detail`, `get-contact-notes`, `get-contact-attachment`,
      `add-contact-note-with-attachments`, `export-contacts`, `move-contact-pipeline`.
- [x] `presentation/` y handlers sin SQL directo.
      `presentation/contact-http.ts` conserva los códigos de estado; los seis handlers de
      `src/app/api/contacts/**` solo hacen auth, Zod/formData, caso de uso y `Response`.
- [x] `dependsOn` en el manifiesto y unresolved “un escritor por tabla” (documentado; sin módulos `public` que declarar).
      `dependsOn` queda vacío y documentado (`CONTACTS_LEGACY_DEPENDENCIES`): las dependencias
      son servicios legacy inyectados desde `infrastructure/`, no `public` de otro módulo.
      **Bloqueado por otros dominios:** siguen escribiendo `lead` los writers de
      `ai/pipeline`, `bot/ficha`, `settings/consents` y `lab/chat` (deuda documentada);
      este módulo es el único escritor de `contact`, `contact_note`,
      `contact_note_attachment` y `contact_assignment_history`.
- [ ] Rewirear los 8 consumidores restantes y quitar el re-export temporal: bloqueado por otros dominios (4 consumidores legacy siguen con firma inmutable).
      4 consumidores ya usan `@/modules/contacts/public` (dos handlers,
      `api/pipeline/leads` y `mcp/server`). **Bloqueado por otros dominios:** 4 consumidores
      (`api/broadcasts`, `automation-flows/service`, `inicio/commands`, `mcp/actions/contacts`)
      siguen pasando `organizationId + actorUserId` y necesitan el adaptador delgado de
      `src/server/contacts.ts` (firma pública inmutable). No se quita el re-export hasta que
      esos dominios migren su llamada a `BusinessContext`.
- [x] Tests de límites con `contactsModule` real, escrituras y regresión; actualizar guardián de auditoría.
      `module-graph.test.ts` usa el manifiesto real + `canImport`; nuevo
      `contacts-write-service.test.ts` con mocks de repositorio/efectos; se actualizaron los
      guardianes de fuente (`audit-integrations`, `contact-notes`, `team-assignments`,
      `ui-improvements`, `pipeline-lead-create-route`, `contacts-permissions`,
      `contacts-customer-roster`) a las nuevas ubicaciones.
- [x] Gates finales y verificación E2E.
      `check-migrations`, `tsc --noEmit`, `eslint .` (solo 3 advertencias preexistentes
      `no-img-element` en `inventory-inspector.tsx`), `vitest run` (285 archivos / 2453 pruebas),
      `next build` y `git diff --check` en verde. E2E no ejecutado (requiere app viva con mocks).

## Limitaciones preservadas (riesgo de romper contratos)

- `application/` usa el cableado por defecto de `infrastructure/` (import directo de los
  adaptadores) en vez de inyección de dependencias: cambiar la firma pública de `createContact`
  y compañía rompería a los 4 consumidores legacy y al MCP. Los puertos existen en `domain/ports.ts`
  y la inyección queda como deuda, no como comportamiento nuevo.
- `serializeContact` mantiene `effectiveSource` importado de `@/server/contact-source` (helper puro
  legacy) para conservar byte-a-byte la forma de `source` de la API.
- `move-contact-pipeline` orquesta escrituras de `lead` cuya puerta única sigue siendo
  `src/server/leads/*` (dominio ajeno); no se crearon permisos nuevos.
- `getContactById`/`getContactStage` siguen exportándose por compatibilidad desde
  `infrastructure/contact-read-repository` y devuelven el DTO `ContactRecord`, nunca filas ORM.
