import { z } from "zod/v3";
import {
  addContactNote,
  createContact,
  deleteContact,
  getContactById,
  getContactStage,
  serializeContact,
  updateContact,
} from "@/server/contacts";
import { canAccess } from "@/server/auth/advisor-scope";
import { defineAction } from "@/server/mcp/registry";
import { normalizeContactPhone } from "@/lib/contact-creation-validation";

const sourceEnum = z.enum([
  "anuncio",
  "organico",
  "referido",
  "conocido",
  "compra",
  "otro",
]);

/** Forma cruda reutilizada por la herramienta nativa `create_contact`. */
export const contactsCreateShape = {
  name: z.string().trim().max(120).optional(),
  phone: z.string().trim().transform(normalizeContactPhone).optional(),
  notes: z.string().max(4000).optional(),
  source: sourceEnum.optional(),
  medium: z.unknown().optional(),
  mediumDetail: z.unknown().optional(),
  stageId: z.string().min(1).max(255).optional(),
  draft: z.boolean().optional(),
};

const contactsCreate = z.object(contactsCreateShape).superRefine((value, ctx) => {
  if (value.draft) return;
  if (!value.name) ctx.addIssue({ code: "custom", path: ["name"], message: "El nombre es obligatorio." });
  if (!value.phone || !/^\d{7,15}$/.test(value.phone)) {
    ctx.addIssue({ code: "custom", path: ["phone"], message: "Teléfono solo dígitos con código de país (ej. 5215512345678)" });
  }
});

const contactsUpdate = z
  .object({
    contactId: z.string().min(1).max(255),
    name: z.string().trim().min(1).max(120).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\d{7,15}$/, "Teléfono solo dígitos con código de país (ej. 5215512345678)")
      .optional(),
    notes: z.string().max(4000).nullable().optional(),
    archived: z.boolean().optional(),
    isDraft: z.boolean().optional(),
    medium: z.unknown().optional(),
    mediumDetail: z.unknown().optional(),
    source: sourceEnum.nullable().optional(),
    purchaseProduct: z.string().max(240).nullable().optional(),
    purchaseDate: z.string().max(40).nullable().optional(),
    purchaseAmountCents: z.number().int().min(0).nullable().optional(),
    ficha: z.record(z.string(), z.unknown()).optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.phone !== undefined ||
      value.notes !== undefined ||
      value.archived !== undefined ||
      value.isDraft !== undefined ||
      value.medium !== undefined ||
      value.mediumDetail !== undefined ||
      value.source !== undefined ||
      value.purchaseProduct !== undefined ||
      value.purchaseDate !== undefined ||
      value.purchaseAmountCents !== undefined ||
      value.ficha !== undefined,
    { message: "Al menos un campo es obligatorio" }
  );

const contactsGet = z.object({
  contactId: z.string().min(1).max(255),
});

const contactsAddNote = z.object({
  contactId: z.string().min(1).max(255),
  body: z.string().trim().min(1).max(4000),
});

const contactsDelete = z.object({
  contactId: z.string().min(1).max(255),
});

export const contactsActions = [
  defineAction({
    name: "contacts.create",
    domain: "contacts",
    kind: "write",
    scope: "crm.contacts.write",
    title: "Crear contacto",
    description:
      "Captura un contacto nuevo con teléfono; crea su lead en el tablero para que aparezca en el Pipeline.",
    input: contactsCreate,
    handler: async (principal, input) => {
      const { draft, ...contactInput } = input;
      const result = await createContact({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        ...contactInput,
        phone: contactInput.phone ?? "",
        isDraft: draft,
        countsForPlan: true,
      });
      if (!result.ok) throw new Error(result.message);
      return {
        text: result.draft
          ? `Borrador de contacto ${result.contact.name} guardado.`
          : `Contacto ${result.contact.name} creado (lead ${result.lead?.id ?? "sin etapa"}).`,
        structuredContent: { contact: result.contact, lead: result.lead },
      };
    },
  }),

  defineAction({
    name: "contacts.update",
    domain: "contacts",
    kind: "write",
    scope: "crm.contacts.write",
    title: "Actualizar contacto",
    description:
      "Actualiza datos de un contacto (nombre, teléfono, notas, fuente, archivado, ficha y detalle de compra).",
    input: contactsUpdate,
    handler: async (principal, input) => {
      const { contactId, ...patch } = input;
      const result = await updateContact({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        contactId,
        ...patch,
      });
      if (!result.ok) throw new Error(result.message);
      return {
        text: `Contacto ${result.contact.name} actualizado.`,
        structuredContent: { contact: result.contact },
      };
    },
  }),

  defineAction({
    name: "contacts.add_note",
    domain: "contacts",
    kind: "write",
    scope: "crm.contacts.write",
    title: "Agregar nota al contacto",
    description: "Agrega una nota al historial del contacto sin alterar sus datos.",
    input: contactsAddNote,
    handler: async (principal, input) => {
      const result = await addContactNote({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        contactId: input.contactId,
        body: input.body,
      });
      if (!result.ok) throw new Error(result.message);
      return {
        text: `Nota agregada a ${input.contactId}.`,
        structuredContent: { contactId: input.contactId, noteId: result.noteId },
      };
    },
  }),

  defineAction({
    name: "contacts.delete",
    domain: "contacts",
    kind: "delete",
    scope: "crm.contacts.delete",
    title: "Eliminar contacto",
    description:
      "Quita el contacto del directorio activo y conserva su conversación e historial en la bandeja.",
    destructive: true,
    input: contactsDelete,
    handler: async (principal, input) => {
      const result = await deleteContact(principal.organizationId, input.contactId);
      if (!result.ok) throw new Error(result.message);
      return {
        text: `Contacto ${input.contactId} archivado del directorio; su historial de conversaciones se conserva en la bandeja.`,
        structuredContent: { contactId: input.contactId, deleted: true, archived: true, historyPreserved: true },
      };
    },
  }),

  defineAction({
    name: "contacts.get",
    domain: "contacts",
    kind: "read",
    scope: "crm.contacts.read",
    title: "Obtener contacto",
    description: "Devuelve un contacto por ID con su etapa de pipeline actual.",
    input: contactsGet,
    handler: async (principal, input) => {
      if (!(await canAccess(principal, "contact", input.contactId))) throw new Error("Contacto no encontrado");
      const contact = await getContactById(principal.organizationId, input.contactId);
      if (!contact) throw new Error("Contacto no encontrado");
      const stage = await getContactStage(principal.organizationId, input.contactId);
      return {
        text: contact.name,
        structuredContent: {
          contact: serializeContact(contact),
          stage: stage
            ? { id: stage.stage.id, name: stage.stage.name }
            : null,
        },
      };
    },
  }),
];
