import { z } from "zod";

export const BUSINESS_EVENT_SOURCE = [
  "user",
  "agent",
  "system",
  "webhook",
  "integration",
] as const;

export const STAGE_CHANGE_SOURCE = [
  "dueno",
  "bot",
  "sistema",
  "migracion",
] as const;

const envelope = {
  eventId: z.string().min(1),
  organizationId: z.string().min(1),
  occurredAt: z.string().datetime(),
  source: z.enum(BUSINESS_EVENT_SOURCE),
  correlationId: z.string().nullable(),
};

const contactCreatedPayloadSchema = z.object({
  contactId: z.string().min(1),
  name: z.string().min(1),
  phone: z.string().nullable().optional(),
  source: z.string().nullable().optional(),
  actorUserId: z.string().nullable().optional(),
});

const contactUpdatedPayloadSchema = z.object({
  contactId: z.string().min(1),
  changedFields: z.array(z.string().min(1)),
  actorUserId: z.string().nullable().optional(),
});

const messageReceivedPayloadSchema = z.object({
  messageId: z.string().min(1),
  conversationId: z.string().min(1),
  channel: z.string().min(1),
  contactId: z.string().nullable().optional(),
  text: z.string().nullable().optional(),
  threadRef: z.string().nullable().optional(),
});

const leadCreatedPayloadSchema = z.object({
  leadId: z.string().min(1),
  contactId: z.string().min(1),
  stageId: z.string().min(1),
  pipeline: z.enum(["prospectos", "clientes"]),
  source: z.enum(STAGE_CHANGE_SOURCE),
  actorUserId: z.string().nullable().optional(),
});

const leadStageChangedPayloadSchema = z.object({
  leadId: z.string().min(1),
  contactId: z.string().min(1),
  fromStageId: z.string().nullable(),
  toStageId: z.string().min(1),
  source: z.enum(STAGE_CHANGE_SOURCE),
  actorUserId: z.string().nullable().optional(),
  lossReason: z.string().nullable().optional(),
});

const wordpressLeadRequestPayloadSchema = z.object({
  integrationId: z.string().min(1),
  contactId: z.string().min(1),
  leadId: z.string().nullable(),
  propertyId: z.string().min(1),
  source: z.literal("wordpress"),
  privacyConsent: z.literal(true),
  privacyConsentVersion: z.string().min(1).max(40),
  attribution: z.record(z.string(), z.string()).default({}),
});

export const contactCreatedEventSchema = z.object({
  ...envelope,
  type: z.literal("contact.created"),
  version: z.literal(1),
  payload: contactCreatedPayloadSchema,
});

export const contactUpdatedEventSchema = z.object({
  ...envelope,
  type: z.literal("contact.updated"),
  version: z.literal(1),
  payload: contactUpdatedPayloadSchema,
});

export const messageReceivedEventSchema = z.object({
  ...envelope,
  type: z.literal("message.received"),
  version: z.literal(1),
  payload: messageReceivedPayloadSchema,
});

export const leadCreatedEventSchema = z.object({
  ...envelope,
  type: z.literal("lead.created"),
  version: z.literal(1),
  payload: leadCreatedPayloadSchema,
});

export const leadStageChangedEventSchema = z.object({
  ...envelope,
  type: z.literal("lead.stage.changed"),
  version: z.literal(1),
  payload: leadStageChangedPayloadSchema,
});

export const wordpressLeadRequestReceivedEventSchema = z.object({
  ...envelope,
  type: z.literal("wordpress.lead.request.received"),
  version: z.literal(1),
  payload: wordpressLeadRequestPayloadSchema,
});

export const businessEventSchema = z.discriminatedUnion("type", [
  contactCreatedEventSchema,
  contactUpdatedEventSchema,
  messageReceivedEventSchema,
  leadCreatedEventSchema,
  leadStageChangedEventSchema,
  wordpressLeadRequestReceivedEventSchema,
]);

export type BusinessEvent = z.infer<typeof businessEventSchema>;
export type BusinessEventType = BusinessEvent["type"];
export type BusinessEventSource = (typeof BUSINESS_EVENT_SOURCE)[number];
export type StageChangeSource = (typeof STAGE_CHANGE_SOURCE)[number];
export type BusinessEventPayload<T extends BusinessEventType> = Extract<
  BusinessEvent,
  { type: T }
>["payload"];

export type BusinessEventDefinition = {
  readonly type: BusinessEventType;
  readonly version: number;
  readonly description: string;
  readonly schema: z.ZodTypeAny;
};

export const BUSINESS_EVENT_CATALOG: readonly BusinessEventDefinition[] = [
  {
    type: "contact.created",
    version: 1,
    description: "Alta de un contacto en el CRM.",
    schema: contactCreatedEventSchema,
  },
  {
    type: "contact.updated",
    version: 1,
    description: "Actualización de la ficha de un contacto.",
    schema: contactUpdatedEventSchema,
  },
  {
    type: "message.received",
    version: 1,
    description: "Mensaje entrante normalizado y persistido.",
    schema: messageReceivedEventSchema,
  },
  {
    type: "lead.created",
    version: 1,
    description: "Oportunidad creada para un contacto.",
    schema: leadCreatedEventSchema,
  },
  {
    type: "lead.stage.changed",
    version: 1,
    description: "Movimiento de una oportunidad entre etapas.",
    schema: leadStageChangedEventSchema,
  },
  {
    type: "wordpress.lead.request.received",
    version: 1,
    description: "Solicitud de información de una propiedad recibida desde WordPress.",
    schema: wordpressLeadRequestReceivedEventSchema,
  },
];

export function findBusinessEventDefinition(
  type: BusinessEventType,
  version = 1
): BusinessEventDefinition | null {
  return (
    BUSINESS_EVENT_CATALOG.find(
      (definition) => definition.type === type && definition.version === version
    ) ?? null
  );
}
