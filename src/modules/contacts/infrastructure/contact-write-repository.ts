import { eq, ne, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  ensureBusinessEventOutboxSchema,
  toOutboxValues,
} from "@/lib/events/business";
import { ensureReadSchema } from "@/server/read-schema";
import {
  findContactById,
  findContactStage,
  toContactRecord,
} from "./contact-read-repository";
import type { ContactRecord } from "@/modules/contacts/domain/contact-record";
import type {
  AssignmentHistoryValues,
  ContactInsertValues,
  ContactOutboxEnqueue,
  ContactRepository,
  NoteValues,
} from "@/modules/contacts/domain/ports";
import {
  searchIdentities,
  shouldSuggestMerge,
  filterAndSortMatches,
  IdentitySearchFields,
  IdentitySearchOptions,
  IdentityMatch,
  IdentitySearchResult,
  normalizeChannelIdentity,
} from "@/modules/contacts/domain/identity-resolution";

/**
 * Implementación Drizzle del puerto `ContactRepository`. Es el único escritor
 * de `contact` y `contact_assignment_history` dentro del módulo. Toda query
 * usa `scoped()` con el `organizationId` del contexto.
 */
export const contactRepository: ContactRepository = {
  findById: findContactById,
  findStage: findContactStage,

  async insert(values: ContactInsertValues, outbox?: ContactOutboxEnqueue) {
    await ensureReadSchema();
    if (outbox) await ensureBusinessEventOutboxSchema();
    const db = getDb();

    return db.transaction(async (tx) => {
      // Paso 1: Normalizar la identidad antes de insertar
      const normalizedWaIdentity = normalizeChannelIdentity(
        "whatsapp",
        values.waIdentity ?? ""
      );

      // Paso 2: Buscar identidades potenciales antes de intentar el insert
      const searchFields: IdentitySearchFields = {
        channel: "whatsapp",
        normalizedIdentity: normalizedWaIdentity,
        name: values.name,
        email: values.email,
        externalId: null,
      };

      const searchOptions: IdentitySearchOptions = {
        channel: "whatsapp",
        excludeContactId: values.id,
        minScore: 50,
      };

      // Ejecutar búsqueda dentro de la misma organización
      const possibleMatches = await tx
        .select({
          contactId: schema.contact.id,
          name: schema.contact.name,
          channel: schema.contact.channel,
          normalizedIdentity: schema.contact.waIdentity,
          email: schema.contact.email,
        })
        .from(schema.contact)
        .where(
          scoped(
            schema.contact.organizationId,
            values.organizationId,
            or(
              eq(schema.contact.waIdentity, normalizedWaIdentity),
              values.email ? eq(schema.contact.email, values.email) : undefined,
              eq(schema.contact.name, values.name)
            )
          )
        )
        .limit(100);
      const identityResult = searchIdentities(
        values.organizationId,
        searchFields,
        searchOptions,
        possibleMatches
      );

      // Paso 3: Verificar si hay coincidencias fuertes
      let duplicateWarning: { ok: boolean; code?: string; message?: string; contact?: ContactRecord } = {
        ok: true,
      };

      if (identityResult.matches.length > 0) {
        const bestMatch = identityResult.matches[0];
        if (bestMatch && bestMatch.score >= 80) {
          duplicateWarning = {
            ok: false,
            code: "duplicate",
            message: `Ya existe un contacto potencialmente idéntico (puntuación ${bestMatch.score}) ${bestMatch.name ? ` "${bestMatch.name}"` : ""} en el canal ${bestMatch.channel}`,
          };
        }
      }

      // Paso 4: Insertar el contacto (el ON ConflictDoNothing manejará colisiones de BD)
      await tx
        .insert(schema.contact)
        .values({
          ...values,
          waIdentity: normalizedWaIdentity,
        })
        .onConflictDoNothing({
          target: [
            schema.contact.organizationId,
            schema.contact.channel,
            schema.contact.waIdentity,
          ],
        });

      // Paso 5: Verificar el resultado real insertado
      const rows = await tx
        .select()
        .from(schema.contact)
        .where(eq(schema.contact.id, values.id))
        .limit(1);
      const row = rows[0];

      if (row && outbox) {
        await tx
          .insert(schema.businessEventOutbox)
          .values(toOutboxValues(outbox.event, outbox.aggregate));
      }

      return {
        inserted: Boolean(row),
        contact: row ? toContactRecord(row) : null,
        ...(duplicateWarning.ok ? {} : { identityWarning: duplicateWarning }),
      };
    });
  },

  async findByWaIdentity(organizationId, waIdentity) {
    const rows = await getDb()
      .select({ id: schema.contact.id, name: schema.contact.name })
      .from(schema.contact)
      .where(
        scoped(
          schema.contact.organizationId,
          organizationId,
          eq(schema.contact.waIdentity, waIdentity)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  },

  async findDuplicateForCompletion(organizationId, channel, waIdentity, excludeId) {
    const rows = await getDb()
      .select({ id: schema.contact.id })
      .from(schema.contact)
      .where(
        scoped(
          schema.contact.organizationId,
          organizationId,
          eq(schema.contact.channel, channel),
          eq(schema.contact.waIdentity, waIdentity),
          ne(schema.contact.id, excludeId)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  },

  async updateFields(organizationId, contactId, set, extras) {
    const db = getDb();
    await db.transaction(async (tx) => {
      await tx
        .update(schema.contact)
        .set(set)
        .where(
          scoped(
            schema.contact.organizationId,
            organizationId,
            eq(schema.contact.id, contactId)
          )
        );
      if (extras.assignment) {
        const a = extras.assignment;
        await tx.insert(schema.contactAssignmentHistory).values({
          id: newId("contactAssignmentHistory"),
          organizationId: a.organizationId,
          contactId: a.contactId,
          previousUserId: a.previousUserId,
          assignedUserId: a.assignedUserId,
          changedBy: a.changedBy,
          reason: a.reason,
        });
      }
      if (extras.note) {
        const n = extras.note;
        await tx.insert(schema.contactNote).values({
          id: newId("contactNote"),
          organizationId: n.organizationId,
          contactId: n.contactId,
          body: n.body,
          source: n.source,
          createdBy: n.createdBy,
        });
      }
      if (extras.priority !== undefined) {
        await tx
          .update(schema.lead)
          .set({ priority: extras.priority, priorityUpdatedAt: extras.now, updatedAt: extras.now })
          .where(
            scoped(
              schema.lead.organizationId,
              organizationId,
              eq(schema.lead.contactId, contactId),
              eq(schema.lead.isPrimary, true)
            )
          );
      }
      if (extras.amountCents !== undefined) {
        await tx
          .update(schema.lead)
          .set({ amountCents: extras.amountCents, updatedAt: extras.now })
          .where(
            scoped(
              schema.lead.organizationId,
              organizationId,
              eq(schema.lead.contactId, contactId),
              eq(schema.lead.isPrimary, true)
            )
          );
      }
    });
  },

  async setDraft(organizationId, contactId, isDraft) {
    await getDb()
      .update(schema.contact)
      .set({ isDraft, updatedAt: new Date() })
      .where(
        scoped(
          schema.contact.organizationId,
          organizationId,
          eq(schema.contact.id, contactId)
        )
      );
  },

  async deleteById(organizationId, contactId) {
    await getDb()
      .delete(schema.contact)
      .where(
        scoped(
          schema.contact.organizationId,
          organizationId,
          eq(schema.contact.id, contactId)
        )
      );
  },

  /**
   * Busca contactos potencialmente duplicados dentro de la misma organización.
   *
   * Considera coincidencias por:
   * - Identidad normalizada (waIdentity) + canal
   * - Nombre exacto
   * - Correo electrónico exacto
   *
   * Los resultados están ordenados por puntuación de afinidad (0-100).
   * Las coincidencias con puntuación >= 80 suelen ser duplicados verdaderos.
   *
   * @param organizationId - ID de la organización activa
   * @fields - Campos de identidad a buscar (canal, identidad, nombre, email)
   * @options - Opciones de búsqueda (umbral mínimo, excluir contacto actual)
   * @returns Resultado con coincidencias ordenadas
   */
  async searchIdentities(
    organizationId: string,
    fields: IdentitySearchFields,
    options: IdentitySearchOptions = {}
  ): Promise<IdentitySearchResult> {
    const conditions = [
      fields.normalizedIdentity
        ? eq(schema.contact.waIdentity, fields.normalizedIdentity)
        : undefined,
      fields.email ? eq(schema.contact.email, fields.email) : undefined,
      fields.name ? eq(schema.contact.name, fields.name) : undefined,
    ].filter((condition) => condition !== undefined);

    if (conditions.length === 0) {
      return searchIdentities(organizationId, fields, options, []);
    }

    const rows = await getDb()
      .select({
        contactId: schema.contact.id,
        name: schema.contact.name,
        channel: schema.contact.channel,
        normalizedIdentity: schema.contact.waIdentity,
        email: schema.contact.email,
      })
      .from(schema.contact)
      .where(
        scoped(
          schema.contact.organizationId,
          organizationId,
          or(...conditions)
        )
      )
      .limit(100);

    return searchIdentities(organizationId, fields, options, rows);
  },

  /**
   * Obtiene las coincidencias de identidad ya procesadas (resultado de searchIdentities).
   *
   * @param result - Resultado de searchIdentities
   * @param minScore - Puntuación mínima para incluir (por defecto 0)
   * @returns Coincidencias filtradas y ordenadas
   */
  async getIdentityMatches(
    result: IdentitySearchResult,
    minScore: number = 0
  ): Promise<Array<IdentityMatch>> {
    return Promise.resolve(filterAndSortMatches(result.matches, minScore));
  },

  /**
   * Determina si dos contactos deben considerarse candidatos a fusión.
   *
   * Una fusión está sugerida cuando:
   * - La puntuación de afinidad es >= 80 (umbral alto)
   * - Hay al menos 2 criterios de coincidencia (canal+identidad + nombre O correo)
   * - No hay datos contradictorios críticos
   *
   * @param a - Primer registro de contacto
   * @param b - Segundo registro de contacto
   * @returns Sugerencia de fusión y razón
   */
  async shouldSuggestMerge(
    a: ContactRecord,
    b: ContactRecord
  ): Promise<{
    suggest: boolean;
    reason: string;
    minScore: number;
  }> {
    return Promise.resolve(shouldSuggestMerge(a, b));
  },
};

/** Inserta una nota derivada (usada por el alta de borrador y el MCP). */
export async function insertNote(values: NoteValues): Promise<string> {
  const id = newId("contactNote");
  await getDb().insert(schema.contactNote).values({ id, ...values });
  return id;
}

/** Historial de alta del responsable (razón `creation`). */
export async function insertAssignmentHistory(
  values: AssignmentHistoryValues
): Promise<void> {
  await getDb().insert(schema.contactAssignmentHistory).values({
    id: newId("contactAssignmentHistory"),
    ...values,
  });
}
