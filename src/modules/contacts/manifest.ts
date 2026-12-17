import { defineModule } from "@/modules/shared";

/**
 * No hay otros módulos de los que `public` importe hoy: las dependencias
 * actuales son servicios legacy inyectados desde `infrastructure/`
 * (`src/server/inbox`, `leads`, `webhooks`, `bot`, `audit`, `projects`).
 * Por eso `dependsOn` queda vacío: declarar una dependencia aquí sin un
 * import desde `public` sería mentira en el grafo.
 */
export const CONTACTS_LEGACY_DEPENDENCIES = [
  "src/server/inbox/lead-activity",
  "src/server/leads/pipeline",
  "src/server/leads/pipeline-schema",
  "src/server/leads/contact-pipeline",
  "src/server/leads/service",
  "src/server/webhooks/dispatcher",
  "src/server/bot/ficha",
  "src/server/audit/service",
  "src/server/projects/members",
  "src/server/contact-source",
] as const;

/**
 * Módulo Contactos.
 *
 * Posee la ficha del contacto, su identidad por canal, notas, consentimiento y
 * el historial de asignación. Escrituras, lecturas, serialización y efectos
 * (lead, webhook, ficha, auditoría) viven en este módulo; `src/server/contacts.ts`
 * queda como adaptador delgado para consumidores con firma legacy.
 */
export const contactsModule = defineModule({
  id: "contacts",
  dependsOn: [],
  owns: [
    "contact",
    "contact_note",
    "contact_note_attachment",
    "contact_assignment_history",
    "contact_consent_event",
  ],
});
