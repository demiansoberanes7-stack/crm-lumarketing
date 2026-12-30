import type { FollowUp } from "@/lib/outcomes";
import type { ContractData } from "@/lib/contract-client-data";
import type { ChannelStatus, SocialKind } from "@/lib/social-posts";
import type { ReminderRepeat } from "@/lib/reminders";
import type { FreeFlyer } from "@/lib/flyer/free";
import type { SpreadsheetContent, SpreadsheetVisibility } from "@/lib/spreadsheet/model";
import type { EventType, NotificationSchedule, Priority, RuleChannel, RuleCondition, RuleRecipients, Scope } from "@/lib/notifications/catalog";
import type { PushPreferences } from "@/lib/notifications/push";
import type { FlyerEdits, FlyerStyle } from "@/lib/flyer/model";
import { eq, sql } from "drizzle-orm";
import type { SiteSettings } from "@/lib/global-channel/settings";
import type { AgentFichaField, AgentRules } from "@/lib/agent-config";
import type {
  ProjectStepDefinition,
  ProjectTemplateStep,
  ProjectTemplateTask,
} from "@/lib/project-templates";
import {
  bigint,
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  primaryKey,
  numeric,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/* ============================================================
 * Auth (Better Auth + plugin organization)
 * ============================================================ */

/**
 * Dinero en centavos. `bigint` y no `integer`: en 32 bits el tope es
 * $21,474,836.47 y una propiedad cara o la suma de una cotización lo rebasa.
 */
const money = (name: string) => bigint(name, { mode: "number" });

export const user = pgTable("user", {
  id: varchar("id", { length: 255 }).primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: varchar("image", { length: 1024 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: varchar("id", { length: 255 }).primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: varchar("ip_address", { length: 45 }),
  userAgent: varchar("user_agent", { length: 1024 }),
  userId: varchar("user_id", { length: 255 })
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  activeOrganizationId: varchar("active_organization_id", { length: 255 }),
});

export const account = pgTable("account", {
  id: varchar("id", { length: 255 }).primaryKey(),
  accountId: varchar("account_id", { length: 255 }).notNull(),
  providerId: varchar("provider_id", { length: 255 }).notNull(),
  userId: varchar("user_id", { length: 255 })
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: varchar("access_token", { length: 2048 }),
  refreshToken: varchar("refresh_token", { length: 2048 }),
  idToken: varchar("id_token", { length: 2048 }),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: varchar("scope", { length: 1024 }),
  password: varchar("password", { length: 255 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: varchar("id", { length: 255 }).primaryKey(),
  identifier: varchar("identifier", { length: 255 }).notNull(),
  value: varchar("value", { length: 255 }).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/* ============================================================
 * MCP OAuth (ChatGPT connection)
 * ============================================================ */

export const mcpAuthorizationCode = pgTable(
  "mcp_authorization_code",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    codeHash: varchar("code_hash", { length: 64 }).notNull().unique(),
    clientId: text("client_id").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    resource: text("resource").notNull(),
    codeChallenge: varchar("code_challenge", { length: 128 }).notNull(),
    codeChallengeMethod: varchar("code_challenge_method", { length: 10 })
      .notNull()
      .default("S256"),
    scopes: text("scopes").notNull(),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("mcp_auth_code_expiry_idx").on(t.expiresAt)]
);

export const mcpAccessToken = pgTable(
  "mcp_access_token",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    clientId: text("client_id").notNull(),
    resource: text("resource").notNull(),
    scopes: text("scopes").notNull(),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("mcp_access_token_expiry_idx").on(t.expiresAt)]
);

export const mcpOauthClient = pgTable("mcp_oauth_client", {
  id: varchar("id", { length: 255 }).primaryKey(),
  clientId: text("client_id").notNull().unique(),
  clientName: text("client_name"),
  redirectUris: text("redirect_uris").notNull(),
  // Último token emitido: permite podar clientes muertos sin borrar vivos.
  lastUsedAt: timestamp("last_used_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Token que cada persona crea en «Mi cuenta» para asistentes sin OAuth. Solo se guarda su huella. */
export const mcpPersonalToken = pgTable(
  "mcp_personal_token",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    /** Primeros caracteres, para reconocerlo en la lista. */
    tokenPrefix: varchar("token_prefix", { length: 24 }).notNull(),
    scopes: text("scopes").notNull(),
    /** NULL = no vence; se revoca a mano. */
    expiresAt: timestamp("expires_at"),
    lastUsedAt: timestamp("last_used_at"),
    revokedAt: timestamp("revoked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("mcp_personal_token_owner_idx").on(t.organizationId, t.userId, t.createdAt)]
);

/** Renueva el acceso de una conexión OAuth sin volver a pedir permiso. Cada uno sirve una vez. */
export const mcpRefreshToken = pgTable(
  "mcp_refresh_token",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    clientName: text("client_name"),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    resource: text("resource").notNull(),
    scopes: text("scopes").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("mcp_refresh_token_owner_idx").on(t.organizationId, t.userId),
    index("mcp_refresh_token_expiry_idx").on(t.expiresAt),
  ]
);

/**
 * Mensajes que un asistente mandó: quién lo autorizó y con qué clave. La misma
 * clave nunca manda dos veces. `sending` y `unknown` tampoco se repiten: no se
 * sabe si llegó.
 */
export const mcpSentMessage = pgTable(
  "mcp_sent_message",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
    conversationId: varchar("conversation_id", { length: 255 }).notNull(),
    /** SHA-256 del envío: la clave no sirve para otro texto. */
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    messageId: varchar("message_id", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mcp_sent_message_key_uq").on(t.organizationId, t.userId, t.idempotencyKey),
    index("mcp_sent_message_message_idx").on(t.organizationId, t.messageId),
  ]
);

/** Trazabilidad de cada llamada MCP, sin textos de mensajes ni datos de clientes. */
export const mcpActionAudit = pgTable(
  "mcp_action_audit",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    action: varchar("action", { length: 128 }).notNull(),
    domain: varchar("domain", { length: 64 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    scope: varchar("scope", { length: 64 }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    input: text("input"),
    resultSummary: text("result_summary"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("mcp_action_audit_org_created_idx").on(t.organizationId, t.createdAt)]
);

/**
 * Quién hizo qué, sobre qué y qué decía antes. Sin claves foráneas: sobrevive al
 * borrado de lo que describe. La base rechaza modificarlo (migración 0168).
 */
export const auditEvent = pgTable(
  "audit_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    actorUserId: varchar("actor_user_id", { length: 255 }).notNull(),
    actorName: varchar("actor_name", { length: 255 }).notNull(),
    actorRole: varchar("actor_role", { length: 32 }).notNull(),
    module: varchar("module", { length: 40 }).notNull(),
    action: varchar("action", { length: 20 }).notNull(),
    recordId: varchar("record_id", { length: 255 }),
    recordLabel: varchar("record_label", { length: 255 }),
    changes: jsonb("changes").$type<{ field: string; from: string | null; to: string | null }[]>(),
    detail: varchar("detail", { length: 255 }),
    ipAddress: varchar("ip_address", { length: 45 }),
    userAgent: varchar("user_agent", { length: 512 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("audit_event_org_created_idx").on(t.organizationId, t.createdAt.desc()),
    index("audit_event_org_actor_idx").on(t.organizationId, t.actorUserId, t.createdAt.desc()),
  ]
);

/**
 * Trazabilidad de acciones del operador sobre OTROS negocios de la instancia
 * (alta, cambio de contraseña, borrado). Sin claves foráneas a propósito: la
 * fila debe sobrevivir al borrado del negocio o de la cuenta que la originó.
 */
export const instanceAdminAudit = pgTable(
  "instance_admin_audit",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    actorUserId: varchar("actor_user_id", { length: 255 }).notNull(),
    actorEmail: varchar("actor_email", { length: 255 }).notNull(),
    action: varchar("action", { length: 64 }).notNull(),
    targetOrganizationId: varchar("target_organization_id", { length: 255 }),
    targetOrganizationName: varchar("target_organization_name", { length: 255 }),
    targetUserId: varchar("target_user_id", { length: 255 }),
    targetUserEmail: varchar("target_user_email", { length: 255 }),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("instance_admin_audit_created_idx").on(t.createdAt)]
);

export const organization = pgTable("organization", {
  id: varchar("id", { length: 255 }).primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 255 }).unique(),
  logo: varchar("logo", { length: 1024 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  metadata: text("metadata"),
});

export const member = pgTable("member", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 })
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  userId: varchar("user_id", { length: 255 })
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  role: varchar("role", { length: 50 }).notNull().default("member"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const invitation = pgTable("invitation", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 })
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  email: varchar("email", { length: 255 }).notNull(),
  role: varchar("role", { length: 50 }),
  status: varchar("status", { length: 50 }).notNull().default("pending"),
  expiresAt: timestamp("expires_at").notNull(),
  inviterId: varchar("inviter_id", { length: 255 })
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ============================================================
 * Dominio (toda tabla lleva organization_id NOT NULL + índice org-first)
 * ============================================================ */

export const contact = pgTable(
  "contact",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    channel: varchar("channel", { length: 20 })
      .notNull()
      .default("whatsapp"),
    waIdentity: varchar("wa_identity", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 20 }),
    waUserId: varchar("wa_user_id", { length: 255 }),
    name: varchar("name", { length: 255 }).notNull(),
    nameSource: varchar("name_source", { length: 20 })
      .notNull()
      .default("perfil"),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    assignedAt: timestamp("assigned_at"),
    /** Miembro responsable de la relación comercial con este contacto. */
    assignedUserId: varchar("assigned_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    notes: text("notes"),
    /** Datos civiles y fiscales usados por las plantillas de contratos. */
    rfc: varchar("rfc", { length: 20 }),
    address: text("address"),
    birthDate: varchar("birth_date", { length: 20 }),
    birthPlace: varchar("birth_place", { length: 120 }),
    occupation: varchar("occupation", { length: 120 }),
    maritalStatus: varchar("marital_status", { length: 30 }),
    /** Operación y firma para el contrato (claves de lib/contract-client-data). */
    contractData: jsonb("contract_data").$type<ContractData>(),
    ficha: jsonb("ficha"),
    source: varchar("source", { length: 20 }),
    /** Producto comprado, solo cuando `source = 'compra'`. */
    purchaseProduct: varchar("purchase_product", { length: 255 }),
    /** Fecha de la compra, solo cuando `source = 'compra'`. */
    purchaseDate: timestamp("purchase_date"),
    /** Monto de la compra en centavos (el del lead es el del trato en curso). */
    purchaseAmountCents: money("purchase_amount_cents"),
    /** Cómo se contactó: red social, llamada, correo o presencial (lib/contact-medium). */
    medium: varchar("medium", { length: 30 }),
    /** La red social elegida, solo cuando `medium = 'red_social'`. */
    mediumDetail: varchar("medium_detail", { length: 60 }),
    /** Se fija al ganar una oportunidad y sobrevive a su archivo o eliminación. */
    customerSince: timestamp("customer_since"),
    /** Cierre marcado a mano en la ficha: es lo que cuentan el Dashboard y los reportes. */
    closedAt: timestamp("closed_at"),
    closedBy: varchar("closed_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    /**
     * Tipo de contacto con nombre editable (Ajustes → Empresa) y pipeline propio.
     * Es solo una etiqueta: si ya es cliente lo dice `customer_since`.
     */
    contactType: varchar("contact_type", { length: 20 }).notNull().default("prospecto"),
    /** Estado operativo del cliente, independiente de la etapa del pipeline. */
    customerStatus: varchar("customer_status", { length: 20 }),
    /** Ficha incompleta guardada para continuarla más tarde. */
    isDraft: boolean("is_draft").notNull().default(false),
    /** Honorario comercial individual en puntos base; null = usar el general. */
    commissionRateBps: integer("commission_rate_bps"),
    /** Canal de adquisición normalizado (catálogo `acquisition_channel`). */
    acquisitionChannelId: varchar("acquisition_channel_id", { length: 255 }).references(
      () => acquisitionChannel.id,
      { onDelete: "set null" }
    ),
    /**
     * Consentimiento explícito para plantillas de WhatsApp de marketing. Meta
     * exige opt-in previo para los mensajes iniciados por el negocio; sin esta
     * marca el worker no manda plantillas MARKETING. NULL = nunca lo otorgó.
     */
    waMarketingOptInAt: timestamp("wa_marketing_opt_in_at"),
    /** Cómo se obtuvo: operador, campaña, importación, formulario… */
    waMarketingOptInSource: varchar("wa_marketing_opt_in_source", { length: 40 }),
    waMarketingOptInBy: varchar("wa_marketing_opt_in_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("contact_org_closed_idx").on(t.organizationId, t.closedAt).where(sql`${t.closedAt} is not null`),
    uniqueIndex("contact_org_channel_identity_uq").on(
      t.organizationId,
      t.channel,
      t.waIdentity
    ),
    index("contact_org_wa_user_id_idx").on(t.organizationId, t.waUserId),
    index("contact_org_name_idx").on(t.organizationId, t.name),
    index("contact_org_assigned_user_idx").on(t.organizationId, t.assignedUserId),
    index("contact_org_customer_since_idx")
      .on(t.organizationId, t.customerSince)
      .where(sql`${t.customerSince} IS NOT NULL`),
    index("contact_org_draft_idx")
      .on(t.organizationId, t.isDraft)
      .where(sql`${t.isDraft} = true`),
  ]
);

/** Historial de altas y reasignaciones del responsable comercial. */
export const contactAssignmentHistory = pgTable(
  "contact_assignment_history",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 })
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    previousUserId: varchar("previous_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    assignedUserId: varchar("assigned_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    changedBy: varchar("changed_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    reason: varchar("reason", { length: 40 }).notNull().default("manual"),
    changedAt: timestamp("changed_at").notNull().defaultNow(),
  },
  (t) => [
    index("contact_assignment_history_org_contact_idx").on(
      t.organizationId,
      t.contactId,
      t.changedAt
    ),
    index("contact_assignment_history_org_assigned_idx").on(
      t.organizationId,
      t.assignedUserId,
      t.changedAt
    ),
  ]
);

export const contactConsentEvent = pgTable(
  "contact_consent_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 }).notNull().references(() => contact.id, { onDelete: "cascade" }),
    consent: varchar("consent", { length: 40 }).notNull(),
    action: varchar("action", { length: 20 }).notNull(),
    source: varchar("source", { length: 120 }),
    recordedBy: varchar("recorded_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("contact_consent_event_org_contact_idx").on(t.organizationId, t.contactId, t.createdAt)]
);

export const pipelineStage = pgTable(
  "pipeline_stage",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    position:   integer("position").notNull(),
    kind: varchar("kind", { length: 20 })
      .notNull()
      .default("open"),
    /** Pipeline al que pertenece la etapa: `prospectos` o `clientes`. */
    pipeline: varchar("pipeline", { length: 20 }).notNull().default("prospectos"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("stage_org_pos_idx").on(t.organizationId, t.position),
    index("stage_org_pipeline_pos_idx").on(t.organizationId, t.pipeline, t.position),
  ]
);

export const pipeline = pgTable(
  "pipeline",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 20 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    ownerUserId: varchar("owner_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    isSystem: boolean("is_system").notNull().default(false),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    archivedAt: timestamp("archived_at"),
  },
  (t) => [uniqueIndex("pipeline_org_key_uq").on(t.organizationId, t.key)]
);

export const lead = pgTable(
  "lead",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 })
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    stageId: varchar("stage_id", { length: 255 })
      .notNull()
      .references(() => pipelineStage.id),
    position:   integer("position").notNull().default(0),
    amountCents:   money("amount_cents"),
    currency: varchar("currency", { length: 10 }),
    /** Propiedad o producto que le interesa. */
    productId: varchar("product_id", { length: 255 }).references((): AnyPgColumn => catalogProduct.id, { onDelete: "set null" }),
    priority: varchar("priority", { length: 20 }),
    priorityUpdatedAt: timestamp("priority_updated_at"),
    lastActivityAt: timestamp("last_activity_at"),
    /** Lead principal del contacto (las rutas 1:1 existentes operan sobre él). */
    isPrimary: boolean("is_primary").notNull().default(true),
    /** Cuándo se calificó, si lo estuvo. */
    qualifiedAt: timestamp("qualified_at"),
    /** Qué criterios de calificación se cumplieron (jsonb). */
    qualificationData: jsonb("qualification_data"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    /** Quitar la oportunidad del Pipeline conserva el lead y el contacto. */
    archivedAt: timestamp("archived_at"),
  },
  (t) => [
    // Un contacto puede tener varias oportunidades (multi-oportunidad): el
    // lead "de siempre" es el que está marcado como principal, no un índice
    // que impedía abrir la segunda. Ver `lead.isPrimary`.
    index("lead_contact_idx").on(t.contactId),
    index("lead_org_stage_idx").on(t.organizationId, t.stageId, t.position),
    index("lead_org_active_stage_pos_idx")
      .on(t.organizationId, t.stageId, t.position)
      .where(sql`${t.archivedAt} IS NULL`),
    uniqueIndex("lead_contact_primary_uq").on(t.organizationId, t.contactId).where(sql`${t.isPrimary} and ${t.archivedAt} is null`),
  ]
);

export const leadStageEvent = pgTable(
  "lead_stage_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    leadId: varchar("lead_id", { length: 255 })
      .notNull()
      .references(() => lead.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 })
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    fromStageId: varchar("from_stage_id", { length: 255 }).references(
      () => pipelineStage.id,
      { onDelete: "set null" }
    ),
    fromStageName: varchar("from_stage_name", { length: 255 }),
    toStageId: varchar("to_stage_id", { length: 255 }).references(
      () => pipelineStage.id,
      { onDelete: "set null" }
    ),
    toStageName: varchar("to_stage_name", { length: 255 }).notNull(),
    toStageKind: varchar("to_stage_kind", { length: 20 })
      .notNull()
      .default("open"),
    occurredAt: timestamp("occurred_at").notNull().defaultNow(),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    source: varchar("source", { length: 20 })
      .notNull()
      .default("dueno"),
    approximate: boolean("approximate").notNull().default(false),
    lossReason: varchar("loss_reason", { length: 30 }),
    lossNote: text("loss_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("lse_org_occurred_idx").on(t.organizationId, t.occurredAt),
    index("lse_lead_occurred_idx").on(t.leadId, t.occurredAt),
    index("lse_org_kind_occurred_idx").on(
      t.organizationId,
      t.toStageKind,
      t.occurredAt
    ),
  ]
);

export const conversation = pgTable(
  "conversation",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 })
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    isTest: boolean("is_test").notNull().default(false),
    channel: varchar("channel", { length: 20 })
      .notNull()
      .default("whatsapp"),
    channelThreadRef: varchar("channel_thread_ref", { length: 255 }),
    aiEnabled: boolean("ai_enabled").notNull().default(true),
    handoffAt: timestamp("handoff_at"),
    handoffReason: varchar("handoff_reason", { length: 30 }),
    lastInboundAt: timestamp("last_inbound_at"),
    lastMessageAt: timestamp("last_message_at"),
    unreadCount:   integer("unread_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("conversation_org_last_idx").on(t.organizationId, t.lastMessageAt),
    uniqueIndex("conversation_org_contact_real_idx")
      .on(t.organizationId, t.contactId)
      .where(sql`${t.isTest} = false`),
  ]
);

export const message = pgTable(
  "message",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: varchar("conversation_id", { length: 255 })
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    waMessageId: varchar("wa_message_id", { length: 255 }).unique(),
    provider: varchar("provider", { length: 20 }),
    providerAccount: varchar("provider_account", { length: 255 }),
    providerMessageId: text("provider_message_id"),
    direction: varchar("direction", { length: 10 }).notNull(),
    type: varchar("type", { length: 50 }).notNull().default("text"),
    text: text("text"),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("pending"),
    error: text("error"),
    aiGenerated: boolean("ai_generated").notNull().default(false),
    origin: varchar("origin", { length: 20 })
      .notNull()
      .default("operator"),
    mediaAssetId: varchar("media_asset_id", { length: 255 }).references(
      () => mediaAsset.id,
      { onDelete: "set null" }
    ),
    waTimestamp: timestamp("wa_timestamp"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("message_org_conv_idx").on(
      t.organizationId,
      t.conversationId,
      t.createdAt
    ),
  ]
);

/** Turnos IA durables: el debounce en memoria solo es una optimización. */
export const agentTurn = pgTable(
  "agent_turn",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: varchar("conversation_id", { length: 255 })
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    sourceMessageId: varchar("source_message_id", { length: 255 })
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    /** Links webhook ingestion, the AI turn and its outbound diagnostics. */
    correlationId: varchar("correlation_id", { length: 255 }),
    status: varchar("status", { length: 20 }).notNull().default("queued"),
    runAt: timestamp("run_at").notNull().defaultNow(),
    lockedUntil: timestamp("locked_until"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("agent_turn_source_uq").on(t.organizationId, t.sourceMessageId),
    uniqueIndex("agent_turn_active_uq")
      .on(t.organizationId, t.conversationId)
      .where(sql`${t.status} IN ('queued', 'running')`),
    index("agent_turn_due_idx").on(t.status, t.runAt, t.lockedUntil),
    check(
      "agent_turn_status_check",
      sql`${t.status} IN ('queued', 'running', 'completed', 'failed', 'cancelled')`
    ),
  ]
);

/**
 * Durable inbox for authenticated provider webhooks. `organizationId` is
 * resolved before insert; the raw payload is never stored without a tenant.
 * A lease keeps the public state machine small (`pending|processed|failed`)
 * while allowing another process to recover work after a crash.
 */
export const inboundWebhookEvent = pgTable(
  "inbound_webhook_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 40 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
    eventType: varchar("event_type", { length: 80 }).notNull(),
    /** JSON envelope scoped to this tenant; cleared after successful processing. */
    rawBody: text("raw_body"),
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    runAt: timestamp("run_at").notNull().defaultNow(),
    lockedUntil: timestamp("locked_until"),
    lockToken: varchar("lock_token", { length: 255 }),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    receivedAt: timestamp("received_at").notNull().defaultNow(),
    processedAt: timestamp("processed_at"),
  },
  (t) => [
    uniqueIndex("inbound_webhook_event_org_provider_key_uq").on(
      t.organizationId,
      t.provider,
      t.idempotencyKey
    ),
    index("inbound_webhook_event_due_idx").on(t.status, t.runAt, t.lockedUntil),
    index("inbound_webhook_event_org_received_idx").on(t.organizationId, t.receivedAt),
    check(
      "inbound_webhook_event_status_check",
      sql`${t.status} IN ('pending', 'processed', 'failed')`
    ),
  ]
);

/** Durable follow-up queue and source of truth for automation metrics. */
export const automationExecution = pgTable(
  "automation_execution",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: varchar("conversation_id", { length: 255 })
      .references(() => conversation.id, { onDelete: "cascade" }),
    ruleId: varchar("rule_id", { length: 80 }).notNull(),
    triggeredBy: varchar("triggered_by", { length: 20 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("queued"),
    scheduledAt: timestamp("scheduled_at").notNull(),
    startedAt: timestamp("started_at"),
    sentAt: timestamp("sent_at"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("automation_execution_due_idx").on(t.status, t.scheduledAt),
    index("automation_execution_org_sent_idx").on(t.organizationId, t.sentAt),
    index("automation_execution_conversation_idx").on(t.conversationId, t.createdAt),
    // El dedup de enqueueFollowUp era SELECT-then-INSERT: dos eventos
    // simultáneos pasaban la revisión y colaban el mismo seguimiento dos
    // veces. El índice único parcial cierra la carrera en la propia BD
    // (una sola ejecución activa por regla y conversación).
    uniqueIndex("automation_execution_active_uq")
      .on(t.organizationId, sql`coalesce(${t.conversationId}, '')`, t.ruleId)
      .where(sql`${t.status} IN ('queued', 'running')`),
  ]
);

export const mediaAsset = pgTable(
  "media_asset",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 }).notNull(),
    waMediaId: varchar("wa_media_id", { length: 255 }),
    provider: varchar("provider", { length: 20 }),
    providerRef: text("provider_ref"),
    providerAccount: varchar("provider_account", { length: 255 }),
    mimeType: varchar("mime_type", { length: 255 }),
    fileName: varchar("file_name", { length: 512 }),
    fileSize:   integer("file_size"),
    caption: text("caption"),
    transcript: text("transcript"),
    transcriptionStatus: varchar("transcription_status", { length: 20 })
      .notNull()
      .default("not_requested"),
    payload: jsonb("payload"),
    storagePath: varchar("storage_path", { length: 512 }),
    fetchStatus: varchar("fetch_status", { length: 20 })
      .notNull()
      .default("pending"),
    fetchError: text("fetch_error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("media_asset_org_idx").on(t.organizationId, t.createdAt),
    index("media_asset_wa_media_idx").on(t.waMediaId),
  ]
);

/**
 * Cola durable de transcripción de notas de voz. Hay una fila por audio: el
 * índice único impide pagar dos veces por el mismo archivo aunque el aviso
 * llegue repetido. No guarda el texto (vive en `media_asset.transcript`), solo
 * el estado y lo necesario para medir calidad, demora y consumo.
 */
export const voiceTranscription = pgTable(
  "voice_transcription",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: varchar("conversation_id", { length: 255 })
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    messageId: varchar("message_id", { length: 255 })
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    assetId: varchar("asset_id", { length: 255 })
      .notNull()
      .references(() => mediaAsset.id, { onDelete: "cascade" }),
    /** `inbound` = llegó del cliente; `manual` = una persona pidió reintentar. */
    trigger: varchar("trigger", { length: 20 }).notNull().default("inbound"),
    /** El agente y los flujos pueden actuar cuando termine. */
    autoReply: boolean("auto_reply").notNull().default(false),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    runAt: timestamp("run_at").notNull().defaultNow(),
    lockedUntil: timestamp("locked_until"),
    lockToken: varchar("lock_token", { length: 255 }),
    errorCode: varchar("error_code", { length: 40 }),
    model: varchar("model", { length: 120 }),
    language: varchar("language", { length: 40 }),
    confidence: real("confidence"),
    durationSeconds: real("duration_seconds"),
    providerMs: integer("provider_ms"),
    /** Inicio del plazo vigente: un reintento manual lo reinicia. */
    requestedAt: timestamp("requested_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("voice_transcription_asset_uq").on(t.assetId),
    index("voice_transcription_due_idx").on(t.status, t.runAt),
    index("voice_transcription_conversation_idx").on(t.conversationId, t.status),
    index("voice_transcription_org_idx").on(t.organizationId, t.createdAt),
    check(
      "voice_transcription_status_check",
      sql`${t.status} IN ('pending', 'running', 'completed', 'uncertain', 'no_speech', 'failed')`
    ),
  ]
);

export const metaCredentials = pgTable(
  "meta_credentials",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    wabaId: varchar("waba_id", { length: 255 }).notNull(),
    phoneNumberId: varchar("phone_number_id", { length: 255 }).notNull(),
    displayPhoneNumber: varchar("display_phone_number", { length: 50 }),
    verifiedName: varchar("verified_name", { length: 255 }),
    tokenCipher: varchar("token_cipher", { length: 1024 }).notNull(),
    tokenIv: varchar("token_iv", { length: 255 }).notNull(),
    tokenTag: varchar("token_tag", { length: 255 }).notNull(),
    status: varchar("status", { length: 30 })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("meta_credentials_org_uq").on(t.organizationId),
    uniqueIndex("meta_credentials_phone_uq").on(t.phoneNumberId),
  ]
);

export const instagramCredentials = pgTable(
  "instagram_credentials",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    source: varchar("source", { length: 20 }).notNull(),
    igUserId: varchar("ig_user_id", { length: 255 }).notNull(),
    accountRef: varchar("account_ref", { length: 255 }),
    username: varchar("username", { length: 255 }),
    tokenCipher: varchar("token_cipher", { length: 1024 }).notNull(),
    tokenIv: varchar("token_iv", { length: 255 }).notNull(),
    tokenTag: varchar("token_tag", { length: 255 }).notNull(),
    webhookSecret: varchar("webhook_secret", { length: 255 }),
    status: varchar("status", { length: 30 })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("instagram_credentials_org_uq").on(t.organizationId),
    uniqueIndex("instagram_credentials_ig_user_uq").on(t.igUserId),
    index("instagram_credentials_account_ref_idx").on(t.accountRef),
  ]
);

export const messengerCredentials = pgTable(
  "messenger_credentials",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    source: varchar("source", { length: 20 })
      .notNull()
      .default("meta"),
    pageId: varchar("page_id", { length: 255 }),
    pageName: varchar("page_name", { length: 255 }),
    accountRef: varchar("account_ref", { length: 255 }),
    tokenCipher: varchar("token_cipher", { length: 1024 }).notNull(),
    tokenIv: varchar("token_iv", { length: 255 }).notNull(),
    tokenTag: varchar("token_tag", { length: 255 }).notNull(),
    webhookSecret: varchar("webhook_secret", { length: 255 }),
    status: varchar("status", { length: 30 })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("messenger_credentials_org_uq").on(t.organizationId),
    uniqueIndex("messenger_credentials_page_uq").on(t.pageId),
    index("messenger_credentials_account_ref_idx").on(t.accountRef),
  ]
);

export const tiktokCredentials = pgTable(
  "tiktok_credentials",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    source: varchar("source", { length: 20 }).notNull().default("zernio"),
    tiktokUserId: varchar("tiktok_user_id", { length: 255 }),
    username: varchar("username", { length: 255 }),
    accountRef: varchar("account_ref", { length: 255 }),
    tokenCipher: varchar("token_cipher", { length: 1024 }).notNull(),
    tokenIv: varchar("token_iv", { length: 255 }).notNull(),
    tokenTag: varchar("token_tag", { length: 255 }).notNull(),
    webhookSecret: varchar("webhook_secret", { length: 255 }),
    status: varchar("status", { length: 30 })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tiktok_credentials_org_uq").on(t.organizationId),
    index("tiktok_credentials_account_ref_idx").on(t.accountRef),
  ]
);

export const agentProfile = pgTable(
  "agent_profile",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    name: varchar("name", { length: 255 }).notNull().default("Asistente"),
    tone: text("tone"),
    instructions: text("instructions"),
    escalationRules: text("escalation_rules"),
    greeting: text("greeting"),
    pipelineKeywords: text("pipeline_keywords"),
    fichaFields: jsonb("ficha_fields").$type<AgentFichaField[]>().notNull().default(sql`'[{"key":"interes","label":"Interés"},{"key":"presupuesto","label":"Presupuesto"},{"key":"ubicacion","label":"Ubicación"},{"key":"plazo","label":"Plazo"},{"key":"preferencias","label":"Preferencias"}]'::jsonb`),
    rules: jsonb("rules").$type<AgentRules>().notNull().default(sql`'{"captureLeadData":true,"sendProductQuotes":true,"handoffOnRequest":true,"moveStageOnIntent":true,"strictKnowledgeBase":true}'::jsonb`),
    aiToken: text("ai_token"),
    aiTokenCipher: text("ai_token_cipher"),
    aiTokenIv: text("ai_token_iv"),
    aiTokenTag: text("ai_token_tag"),
    aiModel: varchar("ai_model", { length: 255 }),
    // Zorro Tech — configuraciones extra del bot
    maxResponseWaitSeconds: integer("max_response_wait_seconds").notNull().default(12),
    responseLanguage: varchar("response_language", { length: 20 }).notNull().default("auto"),
    fallbackLanguage: varchar("fallback_language", { length: 20 }).notNull().default("es"),
    reactWithEmoji: boolean("react_with_emoji").notNull().default(false),
    activeInNewConversations: boolean("active_in_new_conversations").notNull().default(true),
    /** Canales donde la IA no responde; vacío = todos encendidos. */
    disabledChannels: jsonb("disabled_channels").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** Segundo y tercer mensaje si el cliente no contesta (`lib/follow-ups.ts`). */
    followUps: jsonb("follow_ups").$type<FollowUp[]>().notNull().default(sql`'[]'::jsonb`),
    businessIndustry: varchar("business_industry", { length: 100 }),
    businessLocation: varchar("business_location", { length: 255 }),
    businessDescription: text("business_description"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("agent_profile_org_uq").on(t.organizationId)]
);

export const kbEntry = pgTable(
  "kb_entry",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 }).notNull(),
    question: text("question"),
    answer: text("answer"),
    content: text("content"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("kb_org_idx").on(t.organizationId)]
);

export const agentTestRun = pgTable(
  "agent_test_run",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("running"),
    score:   integer("score"),
    error: text("error"),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [
    index("test_run_org_idx").on(t.organizationId, t.startedAt),
    index("test_run_org_status_idx").on(t.organizationId, t.status),
    uniqueIndex("one_running_run_per_org")
      .on(t.organizationId)
      .where(eq(t.status, "running")),
  ]
);

/* ============================================================
 * 015 — Motor de agenda (detrás de la bandera AGENDA)
 * ============================================================ */

export const calendarSettings = pgTable(
  "calendar_settings",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /**
     * `null` = los horarios del negocio, que siguen siendo la fuente cuando un
     * miembro todavía no define los suyos. Así el horario por usuario es
     * aditivo: nadie cambia de comportamiento hasta que configura el suyo.
     */
    userId: varchar("user_id", { length: 255 }).references(() => user.id, {
      onDelete: "cascade",
    }),
    weeklyHours: jsonb("weekly_hours").notNull(),
    slotMinutes:   integer("slot_minutes").notNull().default(30),
    bufferMinutes:   integer("buffer_minutes").notNull().default(0),
    minNoticeHours:   integer("min_notice_hours").notNull().default(2),
    maxDaysAhead:   integer("max_days_ahead").notNull().default(365),
    timezone: varchar("timezone", { length: 50 })
      .notNull()
      .default("America/Tijuana"),
    connector: varchar("connector", { length: 50 })
      .notNull()
      .default("enlace-fijo"),
    meetingLink: varchar("meeting_link", { length: 1024 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  // NULLS NOT DISTINCT es lo que impide dos filas "del negocio" para el mismo
  // org: en un índice único ordinario los NULL no chocan entre sí.
  (t) => [
    unique("calendar_settings_org_user_uq")
      .on(t.organizationId, t.userId)
      .nullsNotDistinct(),
  ]
);

export const booking = pgTable(
  "booking",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 })
      .notNull()
      .default("session"),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("agendada"),
    /** Tipo de actividad del calendario operativo. */
    activityType: varchar("activity_type", { length: 20 })
      .notNull()
      .default("cita"),
    source: varchar("source", { length: 20 })
      .notNull()
      .default("manual"),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    /** Proveedor vinculado; excluyente con `contactId`. */
    supplierId: varchar("supplier_id", { length: 255 }).references(
      (): AnyPgColumn => supplier.id,
      { onDelete: "set null" }
    ),
    projectId: varchar("project_id", { length: 255 }).references(
      () => project.id,
      { onDelete: "set null" }
    ),
    conversationId: varchar("conversation_id", { length: 255 }).references(
      () => conversation.id,
      { onDelete: "set null" }
    ),
    leadId: varchar("lead_id", { length: 255 }).references(() => lead.id, {
      onDelete: "set null",
    }),
    /**
     * Motivo propio de la cita. `null` = se muestra el nombre del contacto, que
     * es lo que hacían todas las citas antes de esta columna.
     */
    title: varchar("title", { length: 255 }),
    /** Modalidad o lugar: texto libre, no enum (aparecerán modos que nadie previó). */
    location: varchar("location", { length: 255 }),
    /** Quién atiende. Se conserva la cita aunque el miembro cause baja. */
    userId: varchar("user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    scheduledAt: timestamp("scheduled_at").notNull(),
    durationMinutes:   integer("duration_minutes").notNull(),
    connector: varchar("connector", { length: 50 }),
    externalRef: varchar("external_ref", { length: 255 }),
    meetingLink: varchar("meeting_link", { length: 1024 }),
    linkPending: boolean("link_pending").notNull().default(false),
    /**
     * El evento de Google Calendar de esta cita. NO es `external_ref`, que es la
     * referencia del CONECTOR de reuniones: con Google ambos son el mismo evento
     * y la sincronización adopta su id; con Zoom, enlace fijo o sin conector el
     * evento se crea aparte y lleva el enlace en la descripción. Separarlos es
     * lo que hace respondible la pregunta «¿esta cita ya tiene evento?».
     */
    googleEventId: varchar("google_event_id", { length: 255 }),
    isTest: boolean("is_test").notNull().default(false),
    notes: text("notes"),
    /** Cuándo y quién dijo en qué terminó; el resultado es `status`. */
    resolvedAt: timestamp("resolved_at"),
    resolvedBy: varchar("resolved_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    rescheduledAt: timestamp("rescheduled_at"),
    rescheduleCount: integer("reschedule_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("booking_org_when_idx").on(t.organizationId, t.scheduledAt),
    index("booking_project_idx").on(t.projectId),
    index("booking_org_status_idx").on(t.organizationId, t.status),
    index("booking_org_activity_type_idx").on(t.organizationId, t.activityType),
    // La vista de calendario filtra por mes Y por estado; sin esto el planner
    // se queda con el índice de solo fecha y ordena después.
    index("booking_org_when_status_idx").on(
      t.organizationId,
      t.scheduledAt,
      t.status
    ),
    index("booking_org_user_when_idx").on(
      t.organizationId,
      t.userId,
      t.scheduledAt
    ),
    // Por persona: dos asesores sí pueden atender a la misma hora.
    uniqueIndex("booking_org_user_active_slot_idx")
      .on(t.organizationId, t.scheduledAt, sql`coalesce(${t.userId}, ${t.id})`)
      .where(sql`${t.status} = 'agendada' AND ${t.isTest} = false`),
  ]
);

export const offeredSlot = pgTable(
  "offered_slot",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: varchar("conversation_id", { length: 255 })
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    startUtc: timestamp("start_utc").notNull(),
    label: varchar("label", { length: 255 }).notNull(),
    offeredAt: timestamp("offered_at").notNull().defaultNow(),
  },
  (t) => [index("offered_slot_conv_idx").on(t.conversationId, t.startUtc)]
);

export const zoomCredentials = pgTable(
  "zoom_credentials",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    accountId: varchar("account_id", { length: 255 }).notNull(),
    clientId: varchar("client_id", { length: 255 }).notNull(),
    secretCipher: varchar("secret_cipher", { length: 1024 }).notNull(),
    secretIv: varchar("secret_iv", { length: 255 }).notNull(),
    secretTag: varchar("secret_tag", { length: 255 }).notNull(),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("zoom_credentials_org_uq").on(t.organizationId)]
);

export const googleCredentials = pgTable(
  "google_credentials",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /**
     * `null` = el calendario del negocio, que es el que siguen usando los
     * conectores para crear enlaces de Meet. Un valor = el calendario personal
     * de ese miembro, que solo interviene en la sincronización de sus propios
     * eventos. Así la separación por usuario no toca el camino crítico.
     */
    userId: varchar("user_id", { length: 255 }).references(() => user.id, {
      onDelete: "cascade",
    }),
    clientId: varchar("client_id", { length: 255 }).notNull(),
    clientSecretCipher: varchar("client_secret_cipher", { length: 1024 }).notNull(),
    clientSecretIv: varchar("client_secret_iv", { length: 255 }).notNull(),
    clientSecretTag: varchar("client_secret_tag", { length: 255 }).notNull(),
    refreshTokenCipher: varchar("refresh_token_cipher", { length: 1024 }).notNull(),
    refreshTokenIv: varchar("refresh_token_iv", { length: 255 }).notNull(),
    refreshTokenTag: varchar("refresh_token_tag", { length: 255 }).notNull(),
    calendarId: varchar("calendar_id", { length: 255 })
      .notNull()
      .default("primary"),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("connected"),
    syncTasks: boolean("sync_tasks").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("google_credentials_org_user_uq")
      .on(t.organizationId, t.userId)
      .nullsNotDistinct(),
  ]
);

/**
 * La app de Google Cloud de la INSTANCIA: una sola fila ('default') que quien
 * opera el CRM registra una vez. Con ella, cada negocio y cada persona conectan
 * su calendario con un botón. No lleva `organization_id` porque no es de nadie.
 */
export const googleAppConfig = pgTable("google_app_config", {
  id: varchar("id", { length: 255 }).primaryKey(),
  clientId: varchar("client_id", { length: 255 }).notNull(),
  // `sealSecret`: cifrado AES-256-GCM autocontenido.
  clientSecret: text("client_secret").notNull(),
  updatedBy: varchar("updated_by", { length: 255 }).references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Estado pendiente de un flujo OAuth de Google (un solo uso, ~10 minutos).
 *
 * Vive en su tabla y no dentro de `google_credentials` porque ahí
 * `refresh_token` es NOT NULL: mientras el dueño autoriza en Google aún no lo
 * tiene. Aquí viaja solo el client secret (cifrado igual que en credenciales)
 * para poder canjear el `code` al volver del consentimiento.
 */
export const googleOauthState = pgTable(
  "google_oauth_state",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /**
     * `null` = el flujo del negocio. Un valor = el de esa persona, y el callback
     * solo lo consume si es SU sesión: el estado es de un solo uso pero se
     * busca por organización, así que sin esta columna el consentimiento de una
     * persona podía acabar escrito en el calendario de otra.
     */
    userId: varchar("user_id", { length: 255 }).references(() => user.id, {
      onDelete: "cascade",
    }),
    state: varchar("state", { length: 255 }).notNull(),
    clientId: varchar("client_id", { length: 255 }).notNull(),
    clientSecretCipher: varchar("client_secret_cipher", { length: 1024 }).notNull(),
    clientSecretIv: varchar("client_secret_iv", { length: 255 }).notNull(),
    clientSecretTag: varchar("client_secret_tag", { length: 255 }).notNull(),
    calendarId: varchar("calendar_id", { length: 255 }).notNull().default("primary"),
    /** Servicio que se conecta; null = el calendario (migración 0175). */
    service: varchar("service", { length: 40 }),
    /** Verificador PKCE, cifrado. */
    verifier: text("verifier"),
    scopes: text("scopes"),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("google_oauth_state_uq").on(t.state),
    index("google_oauth_state_org_idx").on(t.organizationId),
  ]
);

export const agentTestCase = pgTable(
  "agent_test_case",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    runId: varchar("run_id", { length: 255 })
      .notNull()
      .references(() => agentTestRun.id, { onDelete: "cascade" }),
    persona: varchar("persona", { length: 255 }).notNull(),
    conversationId: varchar("conversation_id", { length: 255 }).references(
      () => conversation.id,
      { onDelete: "set null" }
    ),
    transcript: jsonb("transcript"),
    veredicto: varchar("veredicto", { length: 20 }),
    hallazgos: jsonb("hallazgos"),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("test_case_run_idx").on(t.runId)]
);

/* ============================================================
 * 016 — Atribución de anuncios y Conversions API
 * ============================================================ */

export const adAttribution = pgTable(
  "ad_attribution",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 })
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    conversationId: varchar("conversation_id", { length: 255 })
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    ctwaClid: varchar("ctwa_clid", { length: 255 }),
    sourceId: varchar("source_id", { length: 255 }),
    sourceType: varchar("source_type", { length: 50 }),
    sourceUrl: varchar("source_url", { length: 1024 }),
    headline: varchar("headline", { length: 512 }),
    body: text("body"),
    mediaType: varchar("media_type", { length: 50 }),
    raw: jsonb("raw").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ad_attribution_org_conversation_uq").on(
      t.organizationId,
      t.conversationId
    ),
    index("ad_attribution_org_contact_idx").on(t.organizationId, t.contactId),
  ]
);

export const conversionEvent = pgTable(
  "conversion_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: varchar("conversation_id", { length: 255 })
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    attributionId: varchar("attribution_id", { length: 255 }).references(
      () => adAttribution.id,
      { onDelete: "set null" }
    ),
    eventName: varchar("event_name", { length: 100 }).notNull(),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("pending"),
    error: text("error"),
    fbTraceId: varchar("fb_trace_id", { length: 255 }),
    sentAt: timestamp("sent_at"),
    attempts: integer("attempts").notNull().default(0),
    /** Cuándo toca el siguiente intento; vacío = ya terminó. */
    nextRunAt: timestamp("next_run_at"),
    customData: jsonb("custom_data").$type<Record<string, unknown>>(),
    /** Cuándo pasó de verdad: un reintento reporta esta hora, no la suya. */
    occurredAt: timestamp("occurred_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("conversion_event_org_conv_name_uq").on(
      t.organizationId,
      t.conversationId,
      t.eventName
    ),
    index("conversion_event_org_created_idx").on(
      t.organizationId,
      t.createdAt
    ),
    index("conversion_event_retry_idx").on(t.nextRunAt).where(sql`${t.nextRunAt} IS NOT NULL`),
  ]
);

export const capiSettings = pgTable(
  "capi_settings",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    datasetId: varchar("dataset_id", { length: 255 }).notNull(),
    tokenCipher: varchar("token_cipher", { length: 1024 }).notNull(),
    tokenIv: varchar("token_iv", { length: 255 }).notNull(),
    tokenTag: varchar("token_tag", { length: 255 }).notNull(),
    qualifiedStageId: varchar("qualified_stage_id", { length: 255 }).references(
      () => pipelineStage.id,
      { onDelete: "set null" }
    ),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("capi_settings_org_uq").on(t.organizationId)]
);

/* ============================================================
 * 026 — Formularios de Meta (Lead Ads)
 * ============================================================ */

/**
 * Un envío de un formulario instantáneo de Meta. Las respuestas solo viven aquí
 * mientras se da de alta el prospecto; después quedan en su nota. La fila se
 * conserva sin datos personales aunque se borre el contacto: es lo que impide
 * volver a importar el mismo envío.
 */
export const metaFormLead = pgTable(
  "meta_form_lead",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 }).references(() => contact.id, { onDelete: "set null" }),
    /** Número con el que Meta identifica el envío: la llave para reportarle su avance. */
    metaLeadId: varchar("meta_lead_id", { length: 64 }).notNull(),
    formId: varchar("form_id", { length: 64 }).notNull(),
    formName: varchar("form_name", { length: 255 }),
    campaignId: varchar("campaign_id", { length: 64 }),
    campaignName: varchar("campaign_name", { length: 255 }),
    adName: varchar("ad_name", { length: 255 }),
    adId: varchar("ad_id", { length: 64 }),
    adSetId: varchar("ad_set_id", { length: 64 }),
    adSetName: varchar("ad_set_name", { length: 255 }),
    platform: varchar("platform", { length: 20 }),
    answers: jsonb("answers").$type<{ name: string; values: string[] }[]>(),
    /** Envío de la herramienta de pruebas de Meta: entra, pero no se le reporta. */
    isTest: boolean("is_test").notNull().default(false),
    /** pending | imported. Uno que no se pudo dar de alta se reintenta en cada vuelta. */
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    error: text("error"),
    submittedAt: timestamp("submitted_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("meta_form_lead_org_lead_uq").on(t.organizationId, t.metaLeadId),
    index("meta_form_lead_org_contact_idx").on(t.organizationId, t.contactId),
    index("meta_form_lead_org_submitted_idx").on(t.organizationId, t.submittedAt),
  ]
);

/** Avance de un prospecto que se le reporta a Meta. Una vez por etapa y envío. */
export const metaLeadEvent = pgTable(
  "meta_lead_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    formLeadId: varchar("form_lead_id", { length: 255 })
      .notNull()
      .references(() => metaFormLead.id, { onDelete: "cascade" }),
    eventName: varchar("event_name", { length: 60 }).notNull(),
    occurredAt: timestamp("occurred_at").notNull(),
    /** pending | sent | failed */
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    error: text("error"),
    sentAt: timestamp("sent_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("meta_lead_event_lead_name_uq").on(t.formLeadId, t.eventName),
    index("meta_lead_event_org_status_idx").on(t.organizationId, t.status, t.occurredAt),
  ]
);

/* ============================================================
 * WAHA — Credenciales del adaptador WhatsApp HTTP
 * ============================================================ */

export const wahaCredentials = pgTable(
  "waha_credentials",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    baseUrl: varchar("base_url", { length: 1024 }).notNull(),
    apiKeyCipher: varchar("api_key_cipher", { length: 1024 }).notNull(),
    apiKeyIv: varchar("api_key_iv", { length: 255 }).notNull(),
    apiKeyTag: varchar("api_key_tag", { length: 255 }).notNull(),
    sessionName: varchar("session_name", { length: 100 }).notNull().default("default"),
    status: varchar("status", { length: 30 })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("waha_credentials_org_uq").on(t.organizationId),
  ]
);

/* ============================================================
 * Webhooks salientes — configurables por organización
 * ============================================================ */

export const outboundWebhook = pgTable(
  "outbound_webhook",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    url: varchar("url", { length: 1024 }).notNull(),
    secretCipher: varchar("secret_cipher", { length: 1024 }),
    secretIv: varchar("secret_iv", { length: 255 }),
    secretTag: varchar("secret_tag", { length: 255 }),
    events: jsonb("events").notNull(),
    active: boolean("active").notNull().default(true),
    maxRetries:   integer("max_retries").notNull().default(3),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("outbound_webhook_org_idx").on(t.organizationId),
  ]
);

export const outboundDelivery = pgTable(
  "outbound_delivery",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    webhookId: varchar("webhook_id", { length: 255 })
      .notNull()
      .references(() => outboundWebhook.id, { onDelete: "cascade" }),
    event: varchar("event", { length: 100 }).notNull(),
    payload: jsonb("payload").notNull(),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("pending"),
    attempts:   integer("attempts").notNull().default(0),
    lastStatusCode:   integer("last_status_code"),
    lastError: text("last_error"),
    nextRetryAt: timestamp("next_retry_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    deliveredAt: timestamp("delivered_at"),
  },
  (t) => [
    index("outbound_delivery_org_idx").on(t.organizationId, t.createdAt),
    index("outbound_delivery_webhook_idx").on(t.webhookId),
    index("outbound_delivery_status_idx").on(t.status, t.nextRetryAt),
  ]
);

/* ============================================================
 * Proyectos — seguimiento de proyectos de clientes
 * ============================================================ */

/**
 * Proceso de proyecto configurable por negocio. Los pasos y las tareas
 * iniciales viajan como JSONB; `is_system` protege los tres procesos base
 * del negocio principal. El borrado es lógico (`deletedAt`) para no romper
 * proyectos que ya congelaron su definición.
 */
export const projectTemplate = pgTable(
  "project_template",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 50 }).notNull(),
    label: varchar("label", { length: 255 }).notNull(),
    description: text("description"),
    icon: varchar("icon", { length: 50 }).notNull().default("layers"),
    position: integer("position").notNull().default(0),
    isSystem: boolean("is_system").notNull().default(false),
    isDefault: boolean("is_default").notNull().default(false),
    steps: jsonb("steps").$type<ProjectTemplateStep[]>().notNull().default(sql`'[]'::jsonb`),
    tasks: jsonb("tasks").$type<ProjectTemplateTask[]>().notNull().default(sql`'[]'::jsonb`),
    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("project_template_org_key_uq").on(t.organizationId, t.key),
    index("project_template_org_position_idx").on(t.organizationId, t.position),
    uniqueIndex("project_template_org_default_uq")
      .on(t.organizationId)
      .where(sql`${t.isDefault} = true AND ${t.deletedAt} IS NULL`),
  ]
);

export const projectStage = pgTable("project_stage", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  position: integer("position").notNull(),
}, (t) => [uniqueIndex("project_stage_org_position_uq").on(t.organizationId, t.position)]);

export const project = pgTable(
  "project",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 50 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    /** Proveedor vinculado; excluyente con `contactId`. */
    supplierId: varchar("supplier_id", { length: 255 }).references(
      (): AnyPgColumn => supplier.id,
      { onDelete: "set null" }
    ),
    service: varchar("service", { length: 100 }),
    estado: varchar("estado", { length: 20 })
      .notNull()
      .default("activo"),
    /** Clave del tipo de proyecto (proceso) en `project_template`. */
    projectType: varchar("project_type", { length: 50 })
      .notNull()
      .default("marketing"),
    /** Nombre congelado del proceso al crear el proyecto. */
    projectTypeLabel: varchar("project_type_label", { length: 255 }),
    /** Workflow del expediente (borrador|planeacion|en_proceso|en_revision|completado|cancelado). */
    status: varchar("status", { length: 20 })
      .notNull()
      .default("borrador"),
    startDate: timestamp("start_date"),
    endDate: timestamp("end_date"),
    stageId: varchar("stage_id", { length: 255 }).references(
      () => projectStage.id,
      { onDelete: "set null" }
    ),
    avance:   integer("avance").notNull().default(0),
    prioridad: varchar("prioridad", { length: 20 }),
    riesgo: varchar("riesgo", { length: 20 }),
    notas: text("notas"),
    assignedUserId: varchar("assigned_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    nextMeetingAt: timestamp("next_meeting_at"),
    archivedAt: timestamp("archived_at"),
    lastActivityAt: timestamp("last_activity_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("project_org_code_uq").on(t.organizationId, t.code),
    index("project_org_idx").on(t.organizationId),
    index("project_contact_idx").on(t.contactId),
    index("project_org_type_idx").on(t.organizationId, t.projectType),
  ]
);

/** Pasos del expediente: un registro por paso del stepper del proyecto. */
export const projectStep = pgTable(
  "project_step",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    projectId: varchar("project_id", { length: 255 })
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    stepKey: varchar("step_key", { length: 100 }).notNull(),
    position: integer("position").notNull(),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("pendiente"),
    data: jsonb("data").notNull().default({}),
    /** Definición congelada del paso al crear el proyecto (label, campos, tipo). */
    definition: jsonb("definition").$type<ProjectStepDefinition>(),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("project_step_project_key_uq").on(t.projectId, t.stepKey),
    index("project_step_org_idx").on(t.organizationId),
    index("project_step_project_idx").on(t.projectId),
  ]
);

export const projectStageEvent = pgTable(
  "project_stage_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    projectId: varchar("project_id", { length: 255 })
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    fromStageId: varchar("from_stage_id", { length: 255 }).references(
      () => projectStage.id,
      { onDelete: "set null" }
    ),
    fromStageName: varchar("from_stage_name", { length: 255 }),
    toStageId: varchar("to_stage_id", { length: 255 }).references(
      () => projectStage.id,
      { onDelete: "set null" }
    ),
    toStageName: varchar("to_stage_name", { length: 255 }).notNull(),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    source: varchar("source", { length: 20 })
      .notNull()
      .default("dueno"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("project_stage_event_org_idx").on(t.organizationId, t.createdAt),
    index("project_stage_event_project_idx").on(t.projectId, t.createdAt),
  ]
);

export const projectTask = pgTable(
  "project_task",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    projectId: varchar("project_id", { length: 255 }).references(
      () => project.id,
      { onDelete: "set null" }
    ),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    /** Proveedor vinculado; excluyente con `contactId`. */
    supplierId: varchar("supplier_id", { length: 255 }).references(
      (): AnyPgColumn => supplier.id,
      { onDelete: "set null" }
    ),
    /** Etapa del expediente (project_step.stepKey) a la que pertenece la tarea. */
    stepKey: varchar("step_key", { length: 100 }),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    assigneeId: varchar("assignee_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    priority: varchar("priority", { length: 20 }),
    estado: varchar("estado", { length: 20 })
      .notNull()
      .default("pendiente"),
    dueDate: timestamp("due_date"),
    startAt: timestamp("start_at"),
    endAt: timestamp("end_at"),
    googleEventId: varchar("google_event_id", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    archivedAt: timestamp("archived_at"),
    /** Se cerró sin terminarse; una tarea hecha es `estado = terminado`. */
    outcome: varchar("outcome", { length: 20 }).$type<"concluida" | "no_realizada">(),
    resolvedAt: timestamp("resolved_at"),
    resolvedBy: varchar("resolved_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    rescheduledAt: timestamp("rescheduled_at"),
    rescheduleCount: integer("reschedule_count").notNull().default(0),
  },
  (t) => [
    index("project_task_org_idx").on(t.organizationId),
    index("project_task_project_idx").on(t.projectId),
    index("project_task_project_step_idx").on(t.projectId, t.stepKey),
  ]
);

/**
 * Productos / servicios entregados en el expediente: la sección que imprime
 * el PDF. Un solo renglón por partida (nombre, cantidad, precio), sin
 * versionado — el cotizador es quien maneja versiones.
 */
export const projectItem = pgTable(
  "project_item",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    projectId: varchar("project_id", { length: 255 })
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    productId: varchar("product_id", { length: 255 }).references(
      () => catalogProduct.id,
      { onDelete: "set null" }
    ),
    name: varchar("name").notNull(),
    description: text("description"),
    quantity: integer("quantity").notNull().default(1),
    /** Centavos, como en quote_item. */
    unitPrice: money("unit_price").notNull().default(0),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("project_item_project_idx").on(t.projectId),
    index("project_item_product_idx").on(t.productId),
  ]
);

/* ============================================================
 * Cotizador — catálogo y cotizaciones versionadas
 * ============================================================ */

export const catalogProduct = pgTable(
  "catalog_product",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    /** Inventario unificado: producto/servicio o inmueble. */
    tipo: varchar("tipo", { length: 32 }).notNull().default("producto"),
    /** Estado comercial de la ficha, independiente de `available` (cotizable). */
    estado: varchar("estado", { length: 32 }).notNull().default("disponible"),
    /** Características libres de la ficha (p. ej. superficie, recámaras). */
    caracteristicas: jsonb("caracteristicas").$type<Record<string, string>>(),
    description: text("description"),
    shortDescription: varchar("short_description", { length: 500 }),
    longDescription: text("long_description"),
    /** URL pública del producto (sitio web, marketplace, tienda). */
    websiteUrl: varchar("website_url", { length: 1024 }),
    /** Piezas disponibles. null = sin control de inventario (mostrar "consultar"). */
    stock: integer("stock"),
    /** Comisión específica de la propiedad, en puntos base: 400 = 4%. */
    commissionRateBps: integer("commission_rate_bps").notNull().default(0),
    assignedUserId: varchar("assigned_user_id", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    assignedAt: timestamp("assigned_at"),
    supplierId: varchar("supplier_id", { length: 255 }).references((): AnyPgColumn => supplier.id, { onDelete: "set null" }),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    price:   money("price").notNull().default(0),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    available: boolean("available").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("catalog_product_org_idx").on(t.organizationId),
    index("catalog_product_org_tipo_idx").on(t.organizationId, t.tipo),
    index("catalog_product_org_assigned_idx").on(t.organizationId, t.assignedUserId),
    index("catalog_product_org_supplier_idx").on(t.organizationId, t.supplierId),
  ]
);

export const catalogAssignmentHistory = pgTable(
  "catalog_assignment_history",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    productId: varchar("product_id", { length: 255 }).notNull().references(() => catalogProduct.id, { onDelete: "cascade" }),
    previousUserId: varchar("previous_user_id", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    assignedUserId: varchar("assigned_user_id", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    changedBy: varchar("changed_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    changedAt: timestamp("changed_at").notNull().defaultNow(),
  },
  (t) => [index("catalog_assignment_history_org_product_idx").on(t.organizationId, t.productId, t.changedAt)]
);

/** Configuración del catálogo público individual de cada asesor. */
export const advisorPortal = pgTable(
  "advisor_portal",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 }).notNull().references(() => user.id, { onDelete: "cascade" }),
    slug: varchar("slug", { length: 80 }).notNull(),
    enabled: boolean("enabled").notNull().default(false),
    headline: varchar("headline", { length: 120 }).notNull().default("Propiedades seleccionadas para ti"),
    subtitle: varchar("subtitle", { length: 240 }).notNull().default("Encuentra tu próximo hogar"),
    description: text("description").notNull().default(""),
    photoPath: varchar("photo_path", { length: 255 }),
    logoPath: varchar("logo_path", { length: 255 }),
    websiteOrigin: varchar("website_origin", { length: 255 }),
    webLinkTokenHash: varchar("web_link_token_hash", { length: 64 }),
    webLinkTokenPrefix: varchar("web_link_token_prefix", { length: 16 }),
    whatsappNumber: varchar("whatsapp_number", { length: 24 }).notNull().default(""),
    whatsappMessage: varchar("whatsapp_message", { length: 300 }).notNull().default("Hola, me interesa {producto} ({codigo})."),
    displayName: varchar("display_name", { length: 120 }),
    roleTitle: varchar("role_title", { length: 120 }),
    publicEmail: varchar("public_email", { length: 255 }),
    phone: varchar("phone", { length: 64 }),
    bio: text("bio"),
    visitAddress: varchar("visit_address", { length: 255 }),
    socialLinks: jsonb("social_links").$type<{ facebook: string | null; instagram: string | null; tiktok: string | null }>().notNull().default(sql`'{}'::jsonb`),
    showProperties: boolean("show_properties").notNull().default(true),
    showProducts: boolean("show_products").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("advisor_portal_org_user_uq").on(t.organizationId, t.userId),
    uniqueIndex("advisor_portal_org_slug_uq").on(t.organizationId, t.slug),
    uniqueIndex("advisor_portal_web_link_token_hash_uq").on(t.webLinkTokenHash),
  ]
);

/** Configuración publicable/versionable del catálogo de cada asesor. */
export const advisorCatalogConfig = pgTable(
  "advisor_catalog_config",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    advisorSlug: varchar("advisor_slug", { length: 80 }).notNull(),
    visibilityMode: varchar("visibility_mode", { length: 16 }).notNull().default("public"),
    selectionMode: varchar("selection_mode", { length: 16 }).notNull().default("all"),
    includedPropertyIds: jsonb("included_property_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    excludedPropertyIds: jsonb("excluded_property_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    featuredPropertyIds: jsonb("featured_property_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    manualOrder: jsonb("manual_order").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    configVersion: integer("config_version").notNull().default(1),
    status: varchar("status", { length: 16 }).notNull().default("draft"),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("advisor_catalog_config_org_user_uq").on(t.organizationId, t.userId),
    uniqueIndex("advisor_catalog_config_org_slug_uq").on(t.organizationId, t.advisorSlug),
    index("advisor_catalog_config_org_status_idx").on(t.organizationId, t.status),
  ]
);

/** Vínculos de embed: token hasheado, orígenes permitidos y página destino. */
export const catalogEmbedBinding = pgTable(
  "catalog_embed_binding",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    configId: varchar("config_id", { length: 255 })
      .notNull()
      .references(() => advisorCatalogConfig.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    tokenPrefix: varchar("token_prefix", { length: 16 }).notNull(),
    allowedOrigins: jsonb("allowed_origins").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    targetPageUrl: text("target_page_url"),
    pathnameStrict: boolean("pathname_strict").notNull().default(false),
    status: varchar("status", { length: 16 }).notNull().default("active"),
    expiresAt: timestamp("expires_at"),
    lastVerifiedAt: timestamp("last_verified_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("catalog_embed_binding_token_hash_uq").on(t.tokenHash),
    index("catalog_embed_binding_org_config_idx").on(t.organizationId, t.configId),
  ]
);

/** Temas de landing versionados por organización (CSS + slots, sin JS propio). */
export const landingTheme = pgTable(
  "landing_theme",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    themeKey: varchar("theme_key", { length: 80 }).notNull(),
    version: integer("version").notNull(),
    manifest: jsonb("manifest").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    sourceFolderRef: text("source_folder_ref"),
    status: varchar("status", { length: 16 }).notNull().default("draft"),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    publishedAt: timestamp("published_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("landing_theme_org_key_version_uq").on(t.organizationId, t.themeKey, t.version),
    index("landing_theme_org_key_idx").on(t.organizationId, t.themeKey),
  ]
);

/** Tema activo y overrides de un catálogo, con slug público propio. */
export const advisorLandingAssignment = pgTable(
  "advisor_landing_assignment",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    configId: varchar("config_id", { length: 255 })
      .notNull()
      .references(() => advisorCatalogConfig.id, { onDelete: "cascade" }),
    themeId: varchar("theme_id", { length: 255 })
      .notNull()
      .references(() => landingTheme.id, { onDelete: "restrict" }),
    themeVersion: integer("theme_version").notNull(),
    customOverrides: jsonb("custom_overrides").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    publishedUrlSlug: varchar("published_url_slug", { length: 80 }),
    isActive: boolean("is_active").notNull().default(true),
    assignedBy: varchar("assigned_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    assignedAt: timestamp("assigned_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("advisor_landing_assignment_org_config_uq").on(t.organizationId, t.configId),
    uniqueIndex("advisor_landing_assignment_org_slug_uq").on(t.organizationId, t.publishedUrlSlug),
  ]
);

/** Auditoría append-only de publicaciones del catálogo. */
export const advisorCatalogPublicationEvent = pgTable(
  "advisor_catalog_publication_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    configId: varchar("config_id", { length: 255 })
      .notNull()
      .references(() => advisorCatalogConfig.id, { onDelete: "cascade" }),
    action: varchar("action", { length: 32 }).notNull(),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    occurredAt: timestamp("occurred_at").notNull().defaultNow(),
  },
  (t) => [index("advisor_catalog_pub_event_org_config_idx").on(t.organizationId, t.configId, t.occurredAt)]
);

/**
 * Foto de un producto del catálogo.
 *
 * **Metadatos en la base de datos, nunca el archivo.** Los bytes viven en el
 * mismo volumen de `MEDIA_DIR` que los logos y los adjuntos, dentro de
 * `catalog/`; aquí se guarda la ruta relativa, el MIME que se leyó de los
 * primeros bytes y las dimensiones, para que la rejilla del catálogo reserve el
 * cajón correcto sin descargar nada. Un `bytea` en Postgres inflaría el dump de
 * respaldo —que en Supabase Free es manual y cabe en 500 MB— y rompería el
 * `pg_dump` como rutina de emergencia.
 *
 * `media_asset` no se reutiliza a propósito: esa tabla modela adjuntos de canal
 * (`wa_media_id`, `provider`, `fetch_status`) que se descargan desde Graph y
 * pueden no tener archivo local. Mezclar productos ahí obligaría a enlazar una
 * FK a `catalog_product` en la tabla del buzón y a dejar media columna huérfana
 * en cada lado. Lo que sí se comparte es el pipeline de discos y rutas
 * (`src/server/media-path.ts`), que es donde estaba el trabajo.
 *
 * Sin imagen principal no hay estado roto: `product_image_primary_uq` garantiza
 * que como mucho haya una por producto, y la UI elige la primera por posición
 * cuando ninguna está marcada (subida antigua, o la principal se borró).
 */
export const productImage = pgTable(
  "product_image",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    productId: varchar("product_id", { length: 255 })
      .notNull()
      .references(() => catalogProduct.id, { onDelete: "cascade" }),
    /**
     * Ruta relativa dentro de `MEDIA_DIR/{organizationId}`: `catalog/{id}.jpg`.
     * Relativa y no absoluta para que mover el volumen —o pasar a
     * Supabase Storage— no reescriba filas. La URL pública se reconstruye.
     */
    storagePath: varchar("storage_path", { length: 512 }).notNull(),
    /** MIME leído de la firma de bytes, nunca del `content-type` del cliente. */
    mimeType: varchar("mime_type", { length: 32 }).notNull(),
    bytes: integer("bytes").notNull(),
    /** null si el formato no permite leerlas sin decodificar. */
    width: integer("width"),
    height: integer("height"),
    fichaStoragePath: varchar("ficha_storage_path", { length: 512 }),
    fichaMimeType: varchar("ficha_mime_type", { length: 32 }),
    fichaBytes: integer("ficha_bytes"),
    fichaWidth: integer("ficha_width"),
    fichaHeight: integer("ficha_height"),
    /** Descripción para lectores de pantalla y para la ficha del bot. */
    altText: varchar("alt_text", { length: 255 }),
    /** Orden en la tira de la ficha. Empieza en 0; sin unicidad: manda `created_at`. */
    position: integer("position").notNull().default(0),
    isPrimary: boolean("is_primary").notNull().default(false),
    /** Miembro que la subió. Para "quién cambió la foto" en el registro de actividad. */
    uploadedBy: varchar("uploaded_by", { length: 255 }).references((): AnyPgColumn => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("product_image_product_idx").on(t.productId, t.position),
    index("product_image_org_idx").on(t.organizationId),
    uniqueIndex("product_image_primary_uq").on(t.productId).where(sql`${t.isPrimary}`),
  ]
);

/** Plantillas de volante del negocio: marca, colores y contacto (migración 0150). */
export const flyerTemplate = pgTable(
  "flyer_template",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 60 }).notNull(),
    style: jsonb("style").$type<FlyerStyle>().notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("flyer_template_org_idx").on(t.organizationId),
    uniqueIndex("flyer_template_default_uq").on(t.organizationId).where(sql`${t.isDefault}`),
  ]
);

/**
 * Volante guardado de una propiedad. `edits` lleva solo lo escrito a mano; el
 * resto se vuelve a leer de la propiedad y del asesor cada vez que se abre.
 */
export const productFlyer = pgTable(
  "product_flyer",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    productId: varchar("product_id", { length: 255 }).notNull().references(() => catalogProduct.id, { onDelete: "cascade" }),
    templateId: varchar("template_id", { length: 255 }).references(() => flyerTemplate.id, { onDelete: "set null" }),
    edits: jsonb("edits").$type<FlyerEdits>().notNull().default(sql`'{}'::jsonb`),
    updatedBy: varchar("updated_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("product_flyer_org_product_uq").on(t.organizationId, t.productId)]
);

/** Hoja de volantes de diseño libre (sección Volantes): sin vínculo con inventario ni equipo. */
export const freeFlyer = pgTable(
  "free_flyer",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    designs: jsonb("designs").$type<FreeFlyer[]>().notNull(),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("free_flyer_org_idx").on(t.organizationId, t.updatedAt)]
);

/** Archivo del módulo Hojas de cálculo. `version` evita que dos personas se pisen al guardar. */
export const spreadsheet = pgTable(
  "spreadsheet",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    content: jsonb("content").$type<SpreadsheetContent>().notNull(),
    visibility: varchar("visibility", { length: 20 }).$type<SpreadsheetVisibility>().notNull().default("private"),
    version: integer("version").notNull().default(1),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    updatedBy: varchar("updated_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("spreadsheet_org_idx").on(t.organizationId, t.updatedAt),
    check("spreadsheet_visibility_check", sql`${t.visibility} in ('private', 'team_view', 'team_edit')`),
  ]
);

/**
 * Un insumo de la receta de un producto (migración 0090).
 *
 * **Se guarda la cantidad y el valor; el costo y los porcentajes se calculan.**
 * Ese es el criterio que sostiene todo el módulo: si el almacén guardara
 * `cost_cents` o `share_percent`, un cambio de precio de la cera dejaría cada
 * una de las líneas mintiendo, y nadie avisa de que 40 % de un costo viejo ya no
 * es 40 % de nada. Con `quantity × unit_price_cents` la cuenta se hace siempre
 * contra el dato vivo y el porcentaje que ve el negocio es una consecuencia.
 *
 * `quantity` es la única columna no entera del dinero-medible de la app: admite
 * decimales porque «0,3 kg de cera» es la realidad del taller. Es `numeric`, no
 * `real`: `real` redondea en binario y 0.3 × 80000 da 23999.9999…; `numeric` es
 * exacto. El valor por unidad sí sigue la convención de centavos enteros de todo
 * el CRM (ver `projectItem.unitPrice`).
 *
 * `unit` es una etiqueta libre, no una FK a un catálogo de unidades: el negocio
 * escribe «kg», «g», «ml», «pza» y no hay conversión entre ellas —convertir
 * unidades es la puerta por la que entran los errores de costo del doble o la
 * mitad. Lo que sí depende de ella es el «% de la mezcla», que el servicio solo
 * calcula cuando **todas** las líneas comparten unidad; mezclar 300 g con 2 piezas
 * daría un 60/40 que no significa nada, y es mejor devolver `null` y explicarlo
 * que devolver un número falso.
 */
export const productCostLine = pgTable(
  "product_cost_line",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    productId: varchar("product_id", { length: 255 })
      .notNull()
      .references(() => catalogProduct.id, { onDelete: "cascade" }),
    /** Nombre libre del insumo («Cera de soya», «Esencia vainilla»). */
    name: varchar("name", { length: 255 }).notNull(),
    /** Cantidad usada por unidad de producto vendible, en `unit`. */
    quantity: numeric("quantity", { precision: 14, scale: 4 }).notNull(),
    /** Etiqueta de la medida. No se convierte: solo se compara con las demás. */
    unit: varchar("unit", { length: 16 }).notNull(),
    /** Centavos de UNA `unit`. Entero, como todo el dinero del CRM. */
    unitPriceCents: money("unit_price_cents").notNull(),
    /** Orden en la tabla. Sin unicidad: manda `created_at` en los empates. */
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("product_cost_line_product_idx").on(t.productId, t.position),
    index("product_cost_line_org_idx").on(t.organizationId),
  ]
);

/**
 * Sucursal del negocio. Es el punto donde se lleva el inventario físico; su
 * nombre, dirección y teléfono son del negocio, no del catálogo.
 */
export const branch = pgTable(
  "branch",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    address: varchar("address", { length: 500 }),
    phone: varchar("phone", { length: 32 }),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("branch_org_idx").on(t.organizationId)]
);

/**
 * Cantidad de un producto del catálogo en una sucursal.
 *
 * Es un control **aparte** de `catalog_product.stock`: ese stock general es el
 * que usan el cotizador y el agente para disponibilidad; aquí se sabe en qué
 * sucursal está cada pieza. Un producto por sucursal (índice único), cantidad
 * 0 = enlazado pero agotado en esa sucursal.
 */
export const branchInventory = pgTable(
  "branch_inventory",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    branchId: varchar("branch_id", { length: 255 })
      .notNull()
      .references(() => branch.id, { onDelete: "cascade" }),
    productId: varchar("product_id", { length: 255 })
      .notNull()
      .references(() => catalogProduct.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("branch_inventory_branch_product_uq").on(t.branchId, t.productId),
    index("branch_inventory_org_idx").on(t.organizationId),
    index("branch_inventory_product_idx").on(t.productId),
  ]
);

export const quote = pgTable(
  "quote",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    quoteNumber: varchar("quote_number", { length: 50 }).notNull(),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    /** Oportunidad que originó la cotización: al aceptarla, esa es la que se gana. */
    leadId: varchar("lead_id", { length: 255 }).references((): AnyPgColumn => lead.id, { onDelete: "set null" }),
    acceptedAt: timestamp("accepted_at"),
    /**
     * Teléfono del cliente tal y como lo quiere la cotización. Es de la
     * cotización, no del contacto: el contacto puede no existir (cotización a
     * mano) o tener otro número, y el PDF necesita imprimir el que el operador
     * escribió. `getQuote` usa este y, si está vacío, el del contacto.
     */
    clientPhone: varchar("client_phone", { length: 32 }),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("draft"),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    validUntil: timestamp("valid_until"),
    subtotal:   money("subtotal").notNull().default(0),
    discountType: varchar("discount_type", { length: 20 }),
    discountValue:   money("discount_value"),
    discountAmount:   money("discount_amount").notNull().default(0),
    taxRate:   integer("tax_rate").notNull().default(16),
    taxAmount:   money("tax_amount").notNull().default(0),
    total:   money("total").notNull().default(0),
    paymentPlan: jsonb("payment_plan"),
    paymentMethod: jsonb("payment_method"),
    sendChannel: varchar("send_channel", { length: 20 }),
    message: text("message"),
    version:   integer("version").notNull().default(1),
    lockedAt: timestamp("locked_at"),
    createdBy: varchar("created_by", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    archivedAt: timestamp("archived_at"),
  },
  (t) => [
    uniqueIndex("quote_org_number_uq").on(t.organizationId, t.quoteNumber),
    index("quote_org_idx").on(t.organizationId),
    index("quote_contact_idx").on(t.contactId),
    index("quote_lead_idx").on(t.leadId),
  ]
);

export const whatsappZernio = pgTable("whatsapp_zernio", {
  organizationId: varchar("organization_id", { length: 255 }).primaryKey().references(() => organization.id, { onDelete: "cascade" }),
  accountId: varchar("account_id", { length: 255 }).notNull().unique(),
  cipher: text("cipher").notNull(),
  iv: text("iv").notNull(),
  tag: text("tag").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const quoteItem = pgTable(
  "quote_item",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    quoteId: varchar("quote_id", { length: 255 })
      .notNull()
      .references(() => quote.id, { onDelete: "cascade" }),
    productId: varchar("product_id", { length: 255 }).references(
      () => catalogProduct.id,
      { onDelete: "set null" }
    ),
    name: varchar("name", { length: 255 }).notNull(),
    description: text("description"),
    /**
     * Foto principal que tenía el producto al cotizar, en snapshot como `name`
     * y `description`. `product_id` se pone a null cuando el producto se
     * borra: sin snapshot, la cotización que ya vio el cliente perdería la
     * imagen. Ruta relativa dentro de `MEDIA_DIR/{organizationId}`.
     */
    imageStoragePath: varchar("image_storage_path", { length: 512 }),
    imageMimeType: varchar("image_mime_type", { length: 32 }),
    /** Lo mismo que `product_image.bytes`: sirve para decidir si el archivo
     *  merece leerse antes de empotrarlo en el PDF. */
    imageBytes: integer("image_bytes"),
    quantity:   integer("quantity").notNull().default(1),
    unitPrice:   money("unit_price").notNull().default(0),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    position:   integer("position").notNull().default(0),
  },
  (t) => [
    index("quote_item_quote_idx").on(t.quoteId),
    index("quote_item_org_idx").on(t.organizationId),
  ]
);

export const quoteEvent = pgTable(
  "quote_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    quoteId: varchar("quote_id", { length: 255 })
      .notNull()
      .references(() => quote.id, { onDelete: "cascade" }),
    eventType: varchar("event_type", { length: 50 }).notNull(),
    channel: varchar("channel", { length: 20 }),
    actorId: varchar("actor_id", { length: 255 }).references((): AnyPgColumn => user.id, { onDelete: "set null" }),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("quote_event_org_idx").on(t.organizationId, t.createdAt),
    index("quote_event_quote_idx").on(t.quoteId),
  ]
);

/**
 * Cotizaciones vinculadas a un proyecto (tabla puente del ciclo comercial).
 *
 * Un proyecto puede agrupar varias cotizaciones relacionadas (complementarias
 * o adicionales del mismo trabajo); cada cotización pertenece a un solo
 * proyecto — de ahí el índice único por `quoteId`, que además hace idempotente
 * la conversión "cotización aceptada → proyecto".
 */
export const projectQuote = pgTable(
  "project_quote",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    projectId: varchar("project_id", { length: 255 })
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    quoteId: varchar("quote_id", { length: 255 })
      .notNull()
      .references(() => quote.id, { onDelete: "cascade" }),
    linkedAt: timestamp("linked_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("project_quote_org_quote_uq").on(t.organizationId, t.quoteId),
    index("project_quote_project_idx").on(t.projectId),
    index("project_quote_org_idx").on(t.organizationId),
  ]
);

/**
 * Orden de servicio: la unidad operativa derivada de una cotización aceptada.
 * Rastreable hasta su proyecto, cotización y cliente. Los renglones y tareas
 * viven en `project_item` / `project_task` (no se duplican aquí).
 */
export const serviceOrder = pgTable(
  "service_order",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 50 }).notNull(),
    projectId: varchar("project_id", { length: 255 })
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    quoteId: varchar("quote_id", { length: 255 }).references(() => quote.id, {
      onDelete: "set null",
    }),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    /** pendiente | asignada | en_proceso | en_revision | entregada | cancelada */
    status: varchar("status", { length: 20 }).notNull().default("pendiente"),
    priority: varchar("priority", { length: 20 }),
    assignedUserId: varchar("assigned_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    startDate: timestamp("start_date"),
    dueDate: timestamp("due_date"),
    deliveredAt: timestamp("delivered_at"),
    notes: text("notes"),
    createdBy: varchar("created_by", { length: 255 }).references((): AnyPgColumn => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("service_order_org_code_uq").on(t.organizationId, t.code),
    uniqueIndex("service_order_org_quote_uq").on(t.organizationId, t.quoteId),
    index("service_order_org_idx").on(t.organizationId),
    index("service_order_project_idx").on(t.projectId),
  ]
);

/** Bitácora de estados de la orden de servicio (trazabilidad sin borrar historial). */
export const serviceOrderEvent = pgTable(
  "service_order_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    serviceOrderId: varchar("service_order_id", { length: 255 })
      .notNull()
      .references(() => serviceOrder.id, { onDelete: "cascade" }),
    fromStatus: varchar("from_status", { length: 20 }),
    toStatus: varchar("to_status", { length: 20 }).notNull(),
    actorId: varchar("actor_id", { length: 255 }).references((): AnyPgColumn => user.id, { onDelete: "set null" }),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("service_order_event_org_idx").on(t.organizationId, t.createdAt),
    index("service_order_event_order_idx").on(t.serviceOrderId, t.createdAt),
  ]
);

/* ============================================================
 * Rentas — contratos que alimentan la cobranza y el balance
 * ============================================================ */
export const rentalContract = pgTable(
  "rental_contract",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Ficha de inventario con tipo = inmueble, cuando existe. */
    inventoryId: varchar("inventory_id", { length: 255 }).references(
      () => catalogProduct.id,
      { onDelete: "set null" }
    ),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    /** Proveedor vinculado; excluyente con `contactId`. */
    supplierId: varchar("supplier_id", { length: 255 }).references(
      (): AnyPgColumn => supplier.id,
      { onDelete: "set null" }
    ),
    tenantName: varchar("tenant_name", { length: 255 }).notNull(),
    monthlyRent: money("monthly_rent").notNull(),
    deposit: money("deposit").notNull().default(0),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    paymentDay: integer("payment_day").notNull().default(1),
    status: varchar("status", { length: 20 }).notNull().default("vigente"),
    notes: text("notes"),
    /** Responsable heredado del contacto por defecto; admite cambios por contrato. */
    assignedUserId: varchar("assigned_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    createdBy: varchar("created_by", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("rental_contract_org_idx").on(t.organizationId),
    index("rental_contract_org_status_idx").on(t.organizationId, t.status),
    index("rental_contract_org_assigned_user_idx").on(t.organizationId, t.assignedUserId),
  ]
);

/* ============================================================
 * Expedientes — carpetas documentales y sus PDF
 * ============================================================ */
export const expediente = pgTable(
  "expediente",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    /** Cierre al que corresponde. */
    closingId: varchar("closing_id", { length: 255 }).references((): AnyPgColumn => closing.id, { onDelete: "set null" }),
    status: varchar("status", { length: 20 }).notNull().default("abierto"),
    /** Lo que se ganará en la negociación, en centavos. Solo administración. */
    expectedGainCents: money("expected_gain_cents"),
    /** Cliente de la negociación: une su cierre con la campaña que lo trajo. */
    contactId: varchar("contact_id", { length: 255 }).references(() => contact.id, { onDelete: "set null" }),
    closedAt: timestamp("closed_at"),
    createdBy: varchar("created_by", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    /** Responsable propio, heredado del cliente al crear si no se cambia. */
    assignedUserId: varchar("assigned_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("expediente_org_idx").on(t.organizationId),
    index("expediente_contact_idx").on(t.contactId),
    index("expediente_org_assigned_user_idx").on(t.organizationId, t.assignedUserId),
  ]
);

export const expedienteDocumento = pgTable(
  "expediente_documento",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    scope: varchar("scope", { length: 20 }).notNull(),
    ownerId: varchar("owner_id", { length: 255 }).notNull(),
    folder: varchar("folder", { length: 500 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    storagePath: varchar("storage_path", { length: 512 }).notNull(),
    bytes: integer("bytes").notNull(),
    mimeType: varchar("mime_type", { length: 32 }).notNull().default("application/pdf"),
    uploadedBy: varchar("uploaded_by", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("expediente_documento_org_idx").on(t.organizationId),
    index("expediente_documento_owner_idx").on(t.organizationId, t.scope, t.ownerId),
  ]
);

/** Carpetas y subcarpetas vacías o con documentos dentro de un expediente. */
export const expedienteFolder = pgTable(
  "expediente_folder",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    scope: varchar("scope", { length: 20 }).notNull(),
    ownerId: varchar("owner_id", { length: 255 }).notNull(),
    name: varchar("name", { length: 80 }).notNull(),
    path: varchar("path", { length: 500 }).notNull(),
    parentPath: varchar("parent_path", { length: 500 }),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("expediente_folder_path_uq").on(t.organizationId, t.scope, t.ownerId, t.path),
    index("expediente_folder_owner_idx").on(t.organizationId, t.scope, t.ownerId),
  ]
);

/* ============================================================
 * Cobranza — cuentas por cobrar, pagos y gastos
 * ============================================================ */
export const charge = pgTable(
  "charge",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    quoteId: varchar("quote_id", { length: 255 }).references(
      () => quote.id,
      { onDelete: "set null" }
    ),
    /** Cobro generado por un contrato de renta; null en cobros manuales. */
    rentalContractId: varchar("rental_contract_id", { length: 255 }).references(
      () => rentalContract.id,
      { onDelete: "set null" }
    ),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    /** Proveedor vinculado; excluyente con `contactId`. */
    supplierId: varchar("supplier_id", { length: 255 }).references(
      (): AnyPgColumn => supplier.id,
      { onDelete: "set null" }
    ),
    concept: varchar("concept", { length: 255 }).notNull(),
    /** Moneda del monto. Los totales se dan por moneda, nunca convertidos. */
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    /** Proyecto al que pertenece un cobro que no nació de una cotización. */
    projectId: varchar("project_id", { length: 255 }).references((): AnyPgColumn => project.id, { onDelete: "set null" }),
    /** Cierre que lo originó: así se sabe cuánto dejó cada operación. */
    closingId: varchar("closing_id", { length: 255 }).references((): AnyPgColumn => closing.id, { onDelete: "set null" }),
    totalAmount:   money("total_amount").notNull().default(0),
    paidAmount:   money("paid_amount").notNull().default(0),
    dueDate: timestamp("due_date"),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("pendiente"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("charge_org_idx").on(t.organizationId),
    index("charge_rental_contract_idx").on(t.rentalContractId),
    index("charge_contact_idx").on(t.contactId),
    index("charge_status_idx").on(t.status),
    uniqueIndex("charge_quote_uq").on(t.organizationId, t.quoteId),
    index("charge_org_project_idx").on(t.organizationId, t.projectId).where(sql`${t.projectId} is not null`),
  ]
);

export const payment = pgTable(
  "payment",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    chargeId: varchar("charge_id", { length: 255 }).references(
      () => charge.id,
      { onDelete: "set null" }
    ),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    /** Proveedor vinculado; excluyente con `contactId`. */
    supplierId: varchar("supplier_id", { length: 255 }).references(
      (): AnyPgColumn => supplier.id,
      { onDelete: "set null" }
    ),
    /** El ingreso de una negociación cerrada: uno por expediente. */
    expedienteId: varchar("expediente_id", { length: 255 }).references((): AnyPgColumn => expediente.id, { onDelete: "set null" }),
    /** Proyecto al que entró este ingreso; null si es general. */
    projectId: varchar("project_id", { length: 255 }).references((): AnyPgColumn => project.id, { onDelete: "set null" }),
    fecha: timestamp("fecha").notNull().defaultNow(),
    /** Moneda del monto. Los totales se dan por moneda, nunca convertidos. */
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    monto:   money("monto").notNull(),
    metodo: varchar("metodo", { length: 50 }).notNull(),
    referencia: varchar("referencia", { length: 255 }),
    comprobanteUrl: varchar("comprobante_url", { length: 1024 }),
    notas: text("notas"),
    createdBy: varchar("created_by", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("payment_expediente_uq").on(t.expedienteId),
    index("payment_org_idx").on(t.organizationId),
    index("payment_charge_idx").on(t.chargeId),
    index("payment_fecha_idx").on(t.fecha),
    index("payment_org_project_idx").on(t.organizationId, t.projectId),
  ]
);

export const expense = pgTable(
  "expense",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    fecha: timestamp("fecha").notNull().defaultNow(),
    /** Expediente cuya utilidad descuenta este gasto; null si es gasto general. */
    expedienteId: varchar("expediente_id", { length: 255 }).references(
      () => expediente.id,
      { onDelete: "set null" }
    ),
    /** Proyecto cuya rentabilidad descuenta este gasto. */
    projectId: varchar("project_id", { length: 255 }).references((): AnyPgColumn => project.id, { onDelete: "set null" }),
    descripcion: varchar("descripcion", { length: 255 }).notNull(),
    categoria: varchar("categoria", { length: 100 }).notNull(),
    proveedor: varchar("proveedor", { length: 255 }),
    /** Moneda del monto. Los totales se dan por moneda, nunca convertidos. */
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    /** El proveedor del catálogo, cuando el nombre escrito coincide con uno solo. */
    supplierId: varchar("supplier_id", { length: 255 }).references((): AnyPgColumn => supplier.id, { onDelete: "set null" }),
    monto:   money("monto").notNull(),
    metodo: varchar("metodo", { length: 50 }).notNull(),
    referencia: varchar("referencia", { length: 255 }),
    comprobanteUrl: varchar("comprobante_url", { length: 1024 }),
    notas: text("notas"),
    createdBy: varchar("created_by", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("expense_org_idx").on(t.organizationId),
    index("expense_fecha_idx").on(t.fecha),
    index("expense_categoria_idx").on(t.categoria),
    index("expense_supplier_idx").on(t.supplierId),
    index("expense_org_expediente_idx").on(t.organizationId, t.expedienteId),
    index("expense_org_project_idx").on(t.organizationId, t.projectId),
  ]
);

/** Objetivos financieros manuales por organización. El progreso se captura en centavos. */
export const financialGoal = pgTable(
  "financial_goal",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    targetAmount: money("target_amount").notNull(),
    currentAmount: money("current_amount").notNull().default(0),
    targetDate: date("target_date"),
    createdBy: varchar("created_by", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("financial_goal_org_idx").on(t.organizationId),
    index("financial_goal_target_date_idx").on(t.targetDate),
    check("financial_goal_target_positive", sql`${t.targetAmount} > 0`),
    check("financial_goal_progress_nonnegative", sql`${t.currentAmount} >= 0`),
    check("financial_goal_progress_within_target", sql`${t.currentAmount} <= ${t.targetAmount}`),
  ]
);

/** Obligaciones pendientes de la empresa y sus pagos parciales. */
export const companyDebt = pgTable(
  "company_debt",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    concept: varchar("concept", { length: 255 }).notNull(),
    creditor: varchar("creditor", { length: 255 }).notNull(),
    originalAmount: money("original_amount").notNull(),
    remainingAmount: money("remaining_amount").notNull(),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    paymentAmount: money("payment_amount").notNull(),
    startDate: date("start_date"),
    nextPaymentDate: date("next_payment_date"),
    dueDate: date("due_date"),
    frequency: varchar("frequency", { length: 20 }).notNull().default("monthly"),
    customInterval: integer("custom_interval"),
    customIntervalUnit: varchar("custom_interval_unit", { length: 10 }),
    totalPayments: integer("total_payments"),
    paymentsMade: integer("payments_made").notNull().default(0),
    indefinite: boolean("indefinite").notNull().default(false),
    paymentDay: integer("payment_day"),
    responsibleUserId: varchar("responsible_user_id", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    status: varchar("status", { length: 20 }).notNull().default("pendiente"),
    notes: text("notes"),
    evidencePath: varchar("evidence_path", { length: 512 }),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("company_debt_org_idx").on(t.organizationId),
    index("company_debt_org_status_idx").on(t.organizationId, t.status),
    index("company_debt_org_next_payment_idx").on(t.organizationId, t.nextPaymentDate),
    check("company_debt_amounts_positive", sql`${t.originalAmount} > 0 AND ${t.paymentAmount} > 0`),
    check("company_debt_remaining_nonnegative", sql`${t.remainingAmount} >= 0`),
  ]
);

export const companyDebtPayment = pgTable(
  "company_debt_payment",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    debtId: varchar("debt_id", { length: 255 }).notNull().references(() => companyDebt.id, { onDelete: "cascade" }),
    amount: money("amount").notNull(),
    paidAt: timestamp("paid_at").notNull().defaultNow(),
    method: varchar("method", { length: 50 }).notNull().default("transferencia"),
    notes: text("notes"),
    expenseId: varchar("expense_id", { length: 255 }).references(() => expense.id, { onDelete: "set null" }),
    nextPaymentDateBefore: date("next_payment_date_before"),
    requestId: varchar("request_id", { length: 255 }).notNull(),
    recordedBy: varchar("recorded_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("company_debt_payment_request_uq").on(t.organizationId, t.requestId),
    index("company_debt_payment_debt_idx").on(t.organizationId, t.debtId),
  ]
);

/* ============================================================
 * Buzón Hostinger — cuentas de correo IMAP/SMTP
 * ============================================================ */

export const emailAccount = pgTable(
  "email_account",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    label: varchar("label", { length: 255 }).notNull(),
    emailAddress: varchar("email_address", { length: 255 }).notNull(),
    fromName: varchar("from_name", { length: 255 }),
    smtpHost: varchar("smtp_host", { length: 255 }).notNull(),
    smtpPort:   integer("smtp_port").notNull().default(465),
    smtpSecure: boolean("smtp_secure").notNull().default(true),
    smtpUser: varchar("smtp_user", { length: 255 }).notNull(),
    smtpPassCipher: varchar("smtp_pass_cipher", { length: 1024 }).notNull(),
    smtpPassIv: varchar("smtp_pass_iv", { length: 255 }).notNull(),
    smtpPassTag: varchar("smtp_pass_tag", { length: 255 }).notNull(),
    imapHost: varchar("imap_host", { length: 255 }).notNull(),
    imapPort:   integer("imap_port").notNull().default(993),
    imapSecure: boolean("imap_secure").notNull().default(true),
    imapUser: varchar("imap_user", { length: 255 }).notNull(),
    imapPassCipher: varchar("imap_pass_cipher", { length: 1024 }).notNull(),
    imapPassIv: varchar("imap_pass_iv", { length: 255 }).notNull(),
    imapPassTag: varchar("imap_pass_tag", { length: 255 }).notNull(),
    signature: text("signature"),
    dailyLimit:   integer("daily_limit").notNull().default(100),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("email_account_org_idx").on(t.organizationId),
  ]
);

export const emailMessage = pgTable(
  "email_message",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    accountId: varchar("account_id", { length: 255 })
      .notNull()
      .references(() => emailAccount.id, { onDelete: "cascade" }),
    messageId: varchar("message_id", { length: 512 }).notNull(),
    threadId: varchar("thread_id", { length: 512 }),
    from: varchar("from_email", { length: 255 }).notNull(),
    to: jsonb("to").notNull(),
    cc: jsonb("cc"),
    subject: varchar("subject", { length: 1024 }),
    bodyText: text("body_text"),
    bodyHtml: text("body_html"),
    attachments: jsonb("attachments"),
    direction: varchar("direction", { length: 10 }).notNull(),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    campaignId: varchar("campaign_id", { length: 255 }).references((): AnyPgColumn => broadcastCampaign.id, { onDelete: "set null" }),
    seen: boolean("seen").notNull().default(false),
    /** Apartado del buzón del CRM (migración 0172). No toca el servidor de correo. */
    archivedAt: timestamp("archived_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("email_message_account_message_uq").on(t.accountId, t.messageId),
    index("email_message_org_idx").on(t.organizationId, t.createdAt),
    index("email_message_thread_idx").on(t.threadId),
    index("email_message_contact_idx").on(t.contactId),
  ]
);

/**
 * Plantilla HTML reutilizable. La campaña copia el HTML en `body_html` al
 * crearse: editar o borrar la plantilla no altera envíos ya guardados.
 */
export const emailTemplate = pgTable(
  "email_template",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 160 }).notNull(),
    subject: varchar("subject", { length: 300 }).notNull(),
    html: text("html").notNull(),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("email_template_org_created_idx").on(t.organizationId, t.createdAt)]
);

/* ============================================================
 * CalTodo — tareas personales con vista de calendario
 * ============================================================ */

export const caltodoTask = pgTable(
  "caltodo_task",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references((): AnyPgColumn => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 }).notNull().references((): AnyPgColumn => user.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    projectId: varchar("project_id", { length: 255 }).references(
      () => project.id,
      { onDelete: "set null" }
    ),
    title: varchar("title", { length: 200 }).notNull(),
    details: text("details"),
    urgent: boolean("urgent").notNull().default(false),
    duration: integer("duration"),
    scheduledStart: timestamp("scheduled_start"),
    scheduledEnd: timestamp("scheduled_end"),
    completed: boolean("completed").notNull().default(false),
    completedAt: timestamp("completed_at"),
    priority: integer("priority").notNull().default(0),
    googleEventId: varchar("google_event_id", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("caltodo_task_org_idx").on(t.organizationId, t.userId),
    index("caltodo_task_completed_idx").on(t.completed),
    index("caltodo_task_contact_idx").on(t.contactId),
  ]
);

export const caltodoSettings = pgTable(
  "caltodo_settings",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references((): AnyPgColumn => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 }).notNull().references((): AnyPgColumn => user.id, { onDelete: "cascade" }),
    workStartHour: integer("work_start_hour").notNull().default(9),
    workEndHour: integer("work_end_hour").notNull().default(17),
    timezone: varchar("timezone", { length: 64 }).notNull().default("America/Tijuana"),
    defaultDuration: integer("default_duration").notNull().default(60),
  },
  (t) => [uniqueIndex("caltodo_settings_org_user_unique").on(t.organizationId, t.userId)]
);

/* ============================================================
 * Proveedores — directorio manual de proveedores del negocio
 * ============================================================ */

export const supplier = pgTable(
  "supplier",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    tradeName: varchar("trade_name", { length: 255 }),
    contactName: varchar("contact_name", { length: 255 }),
    phone: varchar("phone", { length: 30 }),
    email: varchar("email", { length: 254 }),
    rfc: varchar("rfc", { length: 20 }),
    address: varchar("address", { length: 500 }),
    website: varchar("website", { length: 254 }),
    category: varchar("category", { length: 50 }),
    paymentTerms: varchar("payment_terms", { length: 100 }),
    rating: integer("rating"),
    notes: text("notes"),
    archivedAt: timestamp("archived_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("supplier_org_idx").on(t.organizationId),
    index("supplier_org_name_idx").on(t.organizationId, t.name),
  ]
);

/** Catálogo de servicios vendidos por proveedor; distinto del costo incurrido. */
export const supplierService = pgTable(
  "supplier_service",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    supplierId: varchar("supplier_id", { length: 255 })
      .notNull()
      .references(() => supplier.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    costCents: money("cost_cents").notNull().default(0),
    profitPercentBps: integer("profit_percent_bps").notNull().default(0),
    /** `servicio` se revende con ganancia; `insumo` se compra por unidad y se consume. */
    kind: varchar("kind", { length: 16 }).$type<"servicio" | "insumo">().notNull().default("servicio"),
    unit: varchar("unit", { length: 16 }),
    /** Insumo del módulo Insumos que surte; sin llave foránea (ver la migración 0167). */
    materialId: varchar("material_id", { length: 255 }),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("supplier_service_org_supplier_idx").on(t.organizationId, t.supplierId),
    index("supplier_service_org_active_idx").on(t.organizationId, t.active),
  ]
);

/* ============================================================
 * Integraciones — Google Ads, Meta Ads, GA4
 * ============================================================ */

export const integration = pgTable(
  "integration",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 50 }).notNull(), // 'google_ads', 'meta_ads', 'ga4'
    /**
     * Legado en claro: se conserva como fallback de lectura hasta correr
     * `scripts/encrypt-integrations.mjs`. Las escrituras nuevas van al triple
     * cifrado de abajo (AES-256-GCM, patrón 0007).
     */
    credentials: jsonb("credentials").notNull(),
    credentialsCipher: text("credentials_cipher"),
    credentialsIv: text("credentials_iv"),
    credentialsTag: text("credentials_tag"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("integration_org_provider_idx").on(t.organizationId, t.provider),
  ]
);

/* ============================================================
 * Reseñas de Google Business Profile (bandera GOOGLE_BUSINESS)
 * ============================================================ */

/**
 * Credenciales de la app OAuth de Google Cloud del negocio, con scope
 * `business.manage`. Mismo patrón que google_credentials (015): el dueño pega
 * clientId, clientSecret y refreshToken una sola vez; los secretos viajan
 * cifrados (AES-256-GCM, triple cipher/iv/tag).
 */
export const googleBusinessCredentials = pgTable(
  "google_business_credentials",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    clientId: varchar("client_id", { length: 512 }).notNull(),
    clientSecretCipher: text("client_secret_cipher").notNull(),
    clientSecretIv: text("client_secret_iv").notNull(),
    clientSecretTag: text("client_secret_tag").notNull(),
    refreshTokenCipher: text("refresh_token_cipher").notNull(),
    refreshTokenIv: text("refresh_token_iv").notNull(),
    refreshTokenTag: text("refresh_token_tag").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("connected"),
    lastSyncedAt: timestamp("last_synced_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("gb_credentials_org_uq").on(t.organizationId)]
);

/** Ubicaciones (locales) del negocio en Google Business Profile. */
export const googleBusinessLocation = pgTable(
  "google_business_location",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Resource name: `accounts/{a}/locations/{l}`. */
    name: varchar("name", { length: 255 }).notNull(),
    displayName: varchar("display_name", { length: 255 }),
    averageRating: numeric("average_rating", { precision: 3, scale: 2 }),
    reviewCount: integer("review_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("gb_location_org_name_uq").on(t.organizationId, t.name),
    index("gb_location_org_idx").on(t.organizationId),
  ]
);

/**
 * Reseñas públicas. Cada reseña es un mensaje entrante en la conversación del
 * reviewer (canal google_business); `reviewName` es el resource name y la
 * llave de idempotencia del poller.
 */
export const googleBusinessReview = pgTable(
  "google_business_review",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    locationId: varchar("location_id", { length: 255 })
      .notNull()
      .references(() => googleBusinessLocation.id, { onDelete: "cascade" }),
    /** Resource name: `accounts/{a}/locations/{l}/reviews/{r}`. */
    reviewName: varchar("review_name", { length: 255 }).notNull(),
    reviewerName: varchar("reviewer_name", { length: 255 }),
    /** Estrellas 1-5 de la API (ONE..FIVE normalizado a entero). */
    rating: integer("rating").notNull(),
    comment: text("comment"),
    createTime: timestamp("create_time").notNull(),
    updateTime: timestamp("update_time"),
    /** Reply público actual (null = sin respuesta). */
    replyComment: text("reply_comment"),
    repliedAt: timestamp("replied_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("gb_review_org_name_uq").on(t.organizationId, t.reviewName),
    index("gb_review_org_location_idx").on(t.organizationId, t.locationId),
  ]
);

/**
 * Credenciales OAuth de Mercado Libre (canal `mercado_libre`, mensajería
 * post-venta). Mismo patrón que google_business_credentials: el dueño pega
 * clientId, clientSecret y refreshToken; los secretos viven cifrados
 * (AES-256-GCM) y el access token de corta vida se refresca en el poller.
 */
export const marketplaceCredentials = pgTable(
  "marketplace_credentials",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** user_id de la cuenta vendedora (se guarda al conectar vía /users/me). */
    userId: varchar("user_id", { length: 64 }),
    /** Sitio del vendedor (MLM, MLB, MCO, MLC…). */
    siteId: varchar("site_id", { length: 16 }),
    clientId: varchar("client_id", { length: 255 }).notNull(),
    clientSecretCipher: text("client_secret_cipher").notNull(),
    clientSecretIv: text("client_secret_iv").notNull(),
    clientSecretTag: text("client_secret_tag").notNull(),
    refreshTokenCipher: text("refresh_token_cipher").notNull(),
    refreshTokenIv: text("refresh_token_iv").notNull(),
    refreshTokenTag: text("refresh_token_tag").notNull(),
    /** Access token de corta vida; se refresca con el refresh token. */
    accessTokenCipher: text("access_token_cipher"),
    accessTokenIv: text("access_token_iv"),
    accessTokenTag: text("access_token_tag"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    status: varchar("status", { length: 20 }).notNull().default("connected"),
    lastPolledAt: timestamp("last_polled_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ml_credentials_org_uq").on(t.organizationId)]
);

/* ============================================================
 * Ciclo 1 — Modelo comercial, atribución y métricas
 * ============================================================ */

/** Catálogo de canales de adquisición (orgánico, pagado, directo, marketplace…). */
export const acquisitionChannel = pgTable(
  "acquisition_channel",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    kind: varchar("kind", { length: 30 }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("acquisition_channel_org_name_uq").on(t.organizationId, t.name)]
);

/** Campañas de marketing (plataforma discriminatoria: meta_ads, google_ads, manual…). */
export const campaign = pgTable(
  "campaign",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    platform: varchar("platform", { length: 30 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    externalId: varchar("external_id", { length: 255 }),
    objective: varchar("objective", { length: 100 }),
    status: varchar("status", { length: 30 }).notNull().default("active"),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    budgetPlannedCents: money("budget_planned_cents"),
    startDate: timestamp("start_date"),
    endDate: timestamp("end_date"),
    raw: jsonb("raw"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("campaign_org_external_uq")
      .on(t.organizationId, t.platform, t.externalId)
      .where(sql`${t.externalId} IS NOT NULL`),
    index("campaign_org_idx").on(t.organizationId),
  ]
);

/** Conjuntos de anuncios dentro de una campaña. */
export const adSet = pgTable(
  "ad_set",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    campaignId: varchar("campaign_id", { length: 255 })
      .notNull()
      .references(() => campaign.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    externalId: varchar("external_id", { length: 255 }),
    status: varchar("status", { length: 30 }).notNull().default("active"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ad_set_campaign_external_uq")
      .on(t.campaignId, t.externalId)
      .where(sql`${t.externalId} IS NOT NULL`),
  ]
);

/** Creatividades (anuncios) asociadas a un conjunto o campaña. */
export const adCreative = pgTable(
  "ad_creative",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    adSetId: varchar("ad_set_id", { length: 255 }).references(() => adSet.id, {
      onDelete: "cascade",
    }),
    campaignId: varchar("campaign_id", { length: 255 }).references(
      () => campaign.id,
      { onDelete: "cascade" }
    ),
    name: varchar("name", { length: 255 }).notNull(),
    externalId: varchar("external_id", { length: 255 }),
    creativeType: varchar("creative_type", { length: 50 }),
    headline: varchar("headline", { length: 512 }),
    body: text("body"),
    mediaUrl: varchar("media_url", { length: 1024 }),
    status: varchar("status", { length: 30 }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("ad_creative_campaign_idx").on(t.campaignId), uniqueIndex("ad_creative_org_external_uq").on(t.organizationId, t.externalId).where(sql`${t.externalId} IS NOT NULL`)]
);

/** Ofertas comerciales (descuentos, promociones) con vigencia. */
export const offer = pgTable(
  "offer",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    service: varchar("service", { length: 100 }),
    discountType: varchar("discount_type", { length: 20 }),
    discountValue: money("discount_value"),
    status: varchar("status", { length: 30 }).notNull().default("active"),
    startDate: timestamp("start_date"),
    endDate: timestamp("end_date"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("offer_org_idx").on(t.organizationId)]
);

/**
 * Un cierre por operación: junta cliente, oportunidad, propiedad, asesor y monto.
 * `contact.closedAt` es el resumen del último vigente. Se anula, no se borra.
 *
 * `contactId` no lleva aquí su relación porque Drizzle no escribe reglas aplazadas:
 * está en la 0199 y no deja borrar a un cliente con cierres.
 */
export const closing = pgTable(
  "closing",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 }).notNull(),
    leadId: varchar("lead_id", { length: 255 }).references((): AnyPgColumn => lead.id, { onDelete: "set null" }),
    productId: varchar("product_id", { length: 255 }).references((): AnyPgColumn => catalogProduct.id, { onDelete: "set null" }),
    quoteId: varchar("quote_id", { length: 255 }).references((): AnyPgColumn => quote.id, { onDelete: "set null" }),
    advisorUserId: varchar("advisor_user_id", { length: 255 }).references((): AnyPgColumn => user.id, { onDelete: "set null" }),
    /** Valor de la operación. Null si no se capturó. */
    amountCents: money("amount_cents"),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    closedAt: timestamp("closed_at").notNull(),
    notes: text("notes"),
    createdBy: varchar("created_by", { length: 255 }).references((): AnyPgColumn => user.id, { onDelete: "set null" }),
    voidedAt: timestamp("voided_at"),
    voidedBy: varchar("voided_by", { length: 255 }).references((): AnyPgColumn => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("closing_org_id_uq").on(t.organizationId, t.id),
    index("closing_org_closed_idx").on(t.organizationId, t.closedAt).where(sql`${t.voidedAt} is null`),
    index("closing_org_contact_idx").on(t.organizationId, t.contactId),
    uniqueIndex("closing_org_quote_uq").on(t.organizationId, t.quoteId).where(sql`${t.voidedAt} is null and ${t.quoteId} is not null`),
    check("closing_amount_check", sql`${t.amountCents} is null or ${t.amountCents} > 0`),
  ]
);


/** Eventos de atribución first/last touch por contacto. */
export const attributionEvent = pgTable(
  "attribution_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    conversationId: varchar("conversation_id", { length: 255 }).references(
      () => conversation.id,
      { onDelete: "set null" }
    ),
    channelId: varchar("channel_id", { length: 255 }).references(
      () => acquisitionChannel.id,
      { onDelete: "set null" }
    ),
    campaignId: varchar("campaign_id", { length: 255 }).references(
      () => campaign.id,
      { onDelete: "set null" }
    ),
    offerId: varchar("offer_id", { length: 255 }).references(() => offer.id, {
      onDelete: "set null",
    }),
    creativeId: varchar("creative_id", { length: 255 }).references(
      () => adCreative.id,
      { onDelete: "set null" }
    ),
    touchType: varchar("touch_type", { length: 10 }).notNull(),
    attributionType: varchar("attribution_type", { length: 20 }).notNull(),
    source: varchar("source", { length: 100 }),
    medium: varchar("medium", { length: 100 }),
    campaignName: varchar("campaign_name", { length: 255 }),
    utmSource: varchar("utm_source", { length: 255 }),
    utmMedium: varchar("utm_medium", { length: 255 }),
    utmCampaign: varchar("utm_campaign", { length: 255 }),
    utmContent: varchar("utm_content", { length: 255 }),
    utmTerm: varchar("utm_term", { length: 255 }),
    clickId: varchar("click_id", { length: 255 }),
    clickIdType: varchar("click_id_type", { length: 20 }),
    /** Números que entrega la plataforma, tal cual. Vacío = no lo entregó: nunca se completa a mano. */
    platform: varchar("platform", { length: 30 }),
    campaignExternalId: varchar("campaign_external_id", { length: 64 }),
    adSetExternalId: varchar("ad_set_external_id", { length: 64 }),
    adExternalId: varchar("ad_external_id", { length: 64 }),
    adName: varchar("ad_name", { length: 255 }),
    formExternalId: varchar("form_external_id", { length: 64 }),
    leadExternalId: varchar("lead_external_id", { length: 255 }),
    landingPath: varchar("landing_path", { length: 512 }),
    /** Una por mensaje, formulario o solicitud: el reintento de un webhook no suma otro toque. */
    dedupeKey: varchar("dedupe_key", { length: 255 }),
    occurredAt: timestamp("occurred_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("attribution_event_org_contact_idx").on(t.organizationId, t.contactId),
    index("attribution_event_org_occurred_idx").on(t.organizationId, t.occurredAt),
    index("attribution_event_org_touch_idx").on(
      t.organizationId,
      t.touchType,
      t.occurredAt
    ),
    // Un solo primer toque por contacto: hace de idempotencia para el
    // productor (dos webhooks simultáneos no anotan dos "first").
    uniqueIndex("attribution_event_first_uq")
      .on(t.organizationId, t.contactId)
      .where(sql`touch_type = 'first'`),
    uniqueIndex("attribution_event_dedupe_uq").on(t.organizationId, t.dedupeKey).where(sql`${t.dedupeKey} IS NOT NULL`),
    index("attribution_event_org_ad_idx").on(t.organizationId, t.adExternalId).where(sql`${t.adExternalId} IS NOT NULL`),
  ]
);

/** Actividades comerciales de prospección (llamadas, correos, visitas…). */
/**
 * Lo que una persona decidió sobre dos contactos que parecen el mismo. No se
 * fusionan: los reportes los cuentan como una persona y cada uno conserva su
 * historial. `a` siempre es el id menor, para que el par exista una sola vez.
 */
export const contactMatch = pgTable(
  "contact_match",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    contactAId: varchar("contact_a_id", { length: 255 }).notNull().references(() => contact.id, { onDelete: "cascade" }),
    contactBId: varchar("contact_b_id", { length: 255 }).notNull().references(() => contact.id, { onDelete: "cascade" }),
    decision: varchar("decision", { length: 20 }).$type<"misma_persona" | "distintas">().notNull(),
    signals: jsonb("signals").$type<string[]>().notNull().default([]),
    decidedBy: varchar("decided_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("contact_match_pair_uq").on(t.organizationId, t.contactAId, t.contactBId),
    check("contact_match_order_check", sql`${t.contactAId} < ${t.contactBId}`),
    check("contact_match_decision_check", sql`${t.decision} in ('misma_persona', 'distintas')`),
  ]
);

export const activityEvent = pgTable(
  "activity_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    leadId: varchar("lead_id", { length: 255 }).references(() => lead.id, {
      onDelete: "set null",
    }),
    conversationId: varchar("conversation_id", { length: 255 }).references(
      () => conversation.id,
      { onDelete: "set null" }
    ),
    type: varchar("type", { length: 30 }).notNull(),
    direction: varchar("direction", { length: 10 }).notNull().default("outbound"),
    outcome: varchar("outcome", { length: 50 }),
    durationMinutes: integer("duration_minutes"),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    notes: text("notes"),
    occurredAt: timestamp("occurred_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("activity_event_org_contact_idx").on(t.organizationId, t.contactId),
    index("activity_event_org_occurred_idx").on(t.organizationId, t.occurredAt),
    index("activity_event_org_type_idx").on(t.organizationId, t.type, t.occurredAt),
    index("activity_event_org_actor_idx").on(t.organizationId, t.actorUserId),
  ]
);

/** Google Ads métricas: impresiones, clics, costo, conversiones, CTR, CPC, ROAS.
 *  Cada fila representa el rendimiento de un anuncio o grupo de anuncios en
 *  una fecha concreta, asociado a una campaña de la integración Google Ads. */
export const googleAdsMetric = pgTable(
  "google_ads_metric",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    campaignId: varchar("campaign_id", { length: 255 }).notNull(),
    adGroupId: varchar("ad_group_id", { length: 255 }),
    date: date("date").notNull(),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    costCents: money("cost_cents").notNull().default(0),
    conversions: integer("conversions").notNull().default(0),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("google_ads_metric_org_idx").on(t.organizationId),
    index("google_ads_metric_campaign_idx").on(t.campaignId),
    index("google_ads_metric_date_idx").on(t.date),
  ]
);

/** Costo de prestación por servicio/producto, con vigencia. */
export const serviceCost = pgTable(
  "service_cost",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    supplierId: varchar("supplier_id", { length: 255 }).references(
      () => supplier.id,
      { onDelete: "set null" }
    ),
    catalogProductId: varchar("catalog_product_id", { length: 255 }).references(
      () => catalogProduct.id,
      { onDelete: "set null" }
    ),
    service: varchar("service", { length: 100 }),
    name: varchar("name", { length: 255 }).notNull(),
    description: text("description"),
    costCents: money("cost_cents").notNull().default(0),
    profitPercentBps: integer("profit_percent_bps").notNull().default(0),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    effectiveFrom: timestamp("effective_from"),
    effectiveTo: timestamp("effective_to"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("service_cost_org_idx").on(t.organizationId),
    index("service_cost_org_service_idx").on(t.organizationId, t.service),
  ]
);

/** Respaldo inmutable creado antes de una limpieza administrativa. */
export const dataCleanupBackup = pgTable(
  "data_cleanup_backup",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    requestedBy: varchar("requested_by", { length: 255 }).notNull(),
    scope: jsonb("scope").notNull(),
    /** Legacy plaintext payload; kept only for backups created before 0120. */
    records: jsonb("records").notNull(),
    recordsCiphertext: text("records_ciphertext"),
    recordsIv: varchar("records_iv", { length: 32 }),
    recordsTag: varchar("records_tag", { length: 32 }),
    filesCiphertext: text("files_ciphertext"),
    filesIv: varchar("files_iv", { length: 32 }),
    filesTag: varchar("files_tag", { length: 32 }),
    filesManifest: jsonb("files_manifest").notNull().default(sql`'[]'::jsonb`),
    recordCount: integer("record_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => [
    index("data_cleanup_backup_org_idx").on(t.organizationId, t.createdAt),
    index("data_cleanup_backup_expiry_idx").on(t.expiresAt),
  ]
);

/** Estado de sincronización por proveedor de integración. */
export const syncState = pgTable(
  "sync_state",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 50 }).notNull(),
    lastSyncAt: timestamp("last_sync_at"),
    lastStatus: varchar("last_status", { length: 20 }),
    lastError: text("last_error"),
    periodStart: timestamp("period_start"),
    periodEnd: timestamp("period_end"),
    recordsImported: integer("records_imported").notNull().default(0),
    duplicatesDetected: integer("duplicates_detected").notNull().default(0),
    currency: varchar("currency", { length: 10 }),
    detail: jsonb("detail"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sync_state_org_provider_uq").on(t.organizationId, t.provider)]
);

/** Experimentos A/B: hipótesis, variantes y evidencia. */
export const experiment = pgTable(
  "experiment",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    hypothesis: text("hypothesis"),
    problem: text("problem"),
    service: varchar("service", { length: 100 }),
    channelId: varchar("channel_id", { length: 255 }).references(
      () => acquisitionChannel.id,
      { onDelete: "set null" }
    ),
    campaignId: varchar("campaign_id", { length: 255 }).references(
      () => campaign.id,
      { onDelete: "set null" }
    ),
    offerId: varchar("offer_id", { length: 255 }).references(() => offer.id, {
      onDelete: "set null",
    }),
    primaryMetric: varchar("primary_metric", { length: 50 }),
    status: varchar("status", { length: 20 }).notNull().default("borrador"),
    evidenceStatus: varchar("evidence_status", { length: 20 })
      .notNull()
      .default("inconcluso"),
    conclusion: text("conclusion"),
    budgetPlannedCents: money("budget_planned_cents"),
    startDate: timestamp("start_date"),
    endDate: timestamp("end_date"),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("experiment_org_idx").on(t.organizationId)]
);

/** Variantes de un experimento (A/B). */
export const experimentVariant = pgTable(
  "experiment_variant",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    experimentId: varchar("experiment_id", { length: 255 })
      .notNull()
      .references(() => experiment.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 10 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    creativeId: varchar("creative_id", { length: 255 }).references(
      () => adCreative.id,
      { onDelete: "set null" }
    ),
    offerId: varchar("offer_id", { length: 255 }).references(() => offer.id, {
      onDelete: "set null",
    }),
    message: text("message"),
    isControl: boolean("is_control").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("experiment_variant_exp_key_uq").on(t.experimentId, t.key)]
);

/** Observaciones diarias de un experimento por variante. */
export const experimentObservation = pgTable(
  "experiment_observation",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    experimentId: varchar("experiment_id", { length: 255 })
      .notNull()
      .references(() => experiment.id, { onDelete: "cascade" }),
    variantId: varchar("variant_id", { length: 255 })
      .notNull()
      .references(() => experimentVariant.id, { onDelete: "cascade" }),
    observedOn: date("observed_on").notNull(),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    leads: integer("leads").notNull().default(0),
    qualifiedLeads: integer("qualified_leads").notNull().default(0),
    quotes: integer("quotes").notNull().default(0),
    sales: integer("sales").notNull().default(0),
    revenueCents: money("revenue_cents").notNull().default(0),
    costCents: money("cost_cents").notNull().default(0),
    contributionCents: money("contribution_cents").notNull().default(0),
    sampleSize: integer("sample_size"),
    confidenceLow: numeric("confidence_low"),
    confidenceHigh: numeric("confidence_high"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("experiment_observation_unique_idx").on(
      t.experimentId,
      t.variantId,
      t.observedOn
    ),
    index("experiment_observation_org_idx").on(t.organizationId, t.observedOn),
  ]
);

/** Criterios de calificación configurables por organización. */
export const qualificationCriteria = pgTable(
  "qualification_criteria",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    definition: jsonb("definition").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("qualification_criteria_org_uq").on(t.organizationId)]
);

/** Catálogo normalizado de motivos de pérdida (configurable). */
export const lossReasonCatalog = pgTable(
  "loss_reason",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 50 }).notNull(),
    label: varchar("label", { length: 120 }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("loss_reason_org_key_uq").on(t.organizationId, t.key)]
);

/** Ventas de marketplace (Mercado Libre) registradas manualmente. */
export const marketplaceOrder = pgTable(
  "marketplace_order",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    platform: varchar("platform", { length: 30 }).notNull().default("mercado_libre"),
    externalId: varchar("external_id", { length: 255 }),
    orderNumber: varchar("order_number", { length: 100 }).notNull(),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    itemName: varchar("item_name", { length: 255 }).notNull(),
    quantity: integer("quantity").notNull().default(1),
    amountCents: money("amount_cents").notNull().default(0),
    commissionCents: money("commission_cents").notNull().default(0),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    status: varchar("status", { length: 30 }).notNull().default("completed"),
    orderedAt: timestamp("ordered_at").notNull().defaultNow(),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("marketplace_order_org_external_uq")
      .on(t.organizationId, t.platform, t.externalId)
      .where(sql`${t.externalId} IS NOT NULL`),
    index("marketplace_order_org_idx").on(t.organizationId, t.orderedAt),
  ]
);

/** Historial append-only de notas manuales y capturadas por la IA. */
export const contactNote = pgTable(
  "contact_note",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 })
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    source: varchar("source", { length: 20 }).notNull().default("manual"),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("contact_note_org_contact_created_idx").on(t.organizationId, t.contactId, t.createdAt),
    index("contact_note_org_created_idx").on(t.organizationId, t.createdAt),
  ]
);

/** Evidencia privada e inmutable adjunta a una nota de cliente. */
export const contactNoteAttachment = pgTable(
  "contact_note_attachment",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 })
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    noteId: varchar("note_id", { length: 255 })
      .notNull()
      .references(() => contactNote.id, { onDelete: "cascade" }),
    storagePath: varchar("storage_path", { length: 512 }).notNull(),
    mimeType: varchar("mime_type", { length: 40 }).notNull(),
    bytes: integer("bytes").notNull(),
    uploadedBy: varchar("uploaded_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("contact_note_attachment_org_note_idx").on(t.organizationId, t.noteId),
    index("contact_note_attachment_org_contact_idx").on(t.organizationId, t.contactId),
  ]
);

/** A persisted bulk-message campaign. Recipient snapshots live in their own rows. */
export const broadcastCampaign = pgTable(
  "broadcast_campaign",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 160 }).notNull(),
    channel: varchar("channel", { length: 20 }).notNull(),
    senderAccountId: varchar("sender_account_id", { length: 255 }),
    subject: varchar("subject", { length: 1024 }),
    messageText: text("message_text").notNull(),
    /** Copia del HTML al crear la campaña; NULL en campañas de solo texto. */
    bodyHtml: text("body_html"),
    templateName: varchar("template_name", { length: 255 }),
    templateLanguage: varchar("template_language", { length: 20 }),
    templateParams: jsonb("template_params"),
    /** MARKETING | UTILITY | AUTHENTICATION (decide si exige opt-in). */
    templateCategory: varchar("template_category", { length: 20 }),
    /** IMAGE | VIDEO | DOCUMENT cuando la plantilla trae encabezado multimedia. */
    templateHeaderFormat: varchar("template_header_format", { length: 20 }),
    templateHeaderMediaUrl: varchar("template_header_media_url", { length: 2048 }),
    filters: jsonb("filters").notNull().default({}),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    recipientCount: integer("recipient_count").notNull().default(0),
    sentCount: integer("sent_count").notNull().default(0),
    deliveredCount: integer("delivered_count").notNull().default(0),
    readCount: integer("read_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    skippedCount: integer("skipped_count").notNull().default(0),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    scheduledAt: timestamp("scheduled_at"),
    startedAt: timestamp("started_at"),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("broadcast_campaign_org_created_idx").on(t.organizationId, t.createdAt),
    index("broadcast_campaign_status_schedule_idx").on(t.status, t.scheduledAt),
  ]
);

/** Durable recipient-level queue, idempotency, and delivery audit for a campaign. */
export const broadcastRecipient = pgTable(
  "broadcast_recipient",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    campaignId: varchar("campaign_id", { length: 255 })
      .notNull()
      .references(() => broadcastCampaign.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 }).references(() => contact.id, { onDelete: "set null" }),
    conversationId: varchar("conversation_id", { length: 255 }).references(() => conversation.id, { onDelete: "set null" }),
    /** Destinatario de correo (normalizado en minúsculas). NULL en canales de chat. */
    email: varchar("email", { length: 320 }),
    /** Nombre para `{{nombre}}`; si falta se usa la parte local del correo. */
    recipientName: varchar("recipient_name", { length: 255 }),
    channel: varchar("channel", { length: 20 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("queued"),
    messageId: varchar("message_id", { length: 255 }),
    providerMessageId: text("provider_message_id"),
    errorCode: varchar("error_code", { length: 80 }),
    errorMessage: text("error_message"),
    skipReason: varchar("skip_reason", { length: 100 }),
    attempts: integer("attempts").notNull().default(0),
    scheduledAt: timestamp("scheduled_at").notNull().defaultNow(),
    startedAt: timestamp("started_at"),
    sentAt: timestamp("sent_at"),
    deliveredAt: timestamp("delivered_at"),
    readAt: timestamp("read_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("broadcast_recipient_campaign_contact_uq").on(t.campaignId, t.contactId),
    uniqueIndex("broadcast_recipient_campaign_email_uq").on(t.campaignId, t.email),
    index("broadcast_recipient_due_idx").on(t.status, t.scheduledAt),
    index("broadcast_recipient_org_campaign_idx").on(t.organizationId, t.campaignId),
    index("broadcast_recipient_conversation_idx").on(t.organizationId, t.conversationId, t.createdAt),
  ]
);

/**
 * Copiloto — conversaciones del copiloto interno de métricas.
 *
 * El nombre FÍSICO conserva el histórico `watsi_*`: renombrar tablas en
 * producción obligaría a una migración sobre datos vivos y a reescribir el
 * historial ya aplicado. El código y la API hablan de Copiloto; solo el
 * almacenamiento mantiene el nombre viejo.
 */
export const copilotConversation = pgTable(
  "watsi_conversation",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull().default("Nueva conversación"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("watsi_conversation_org_user_idx").on(t.organizationId, t.userId, t.updatedAt),
  ]
);

/** Copiloto — mensajes del copiloto. Nombre físico histórico (ver arriba). */
export const copilotMessage = pgTable(
  "watsi_message",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: varchar("conversation_id", { length: 255 })
      .notNull()
      .references(() => copilotConversation.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 20 }).notNull(),
    content: text("content").notNull(),
    sources: jsonb("sources"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("watsi_message_conversation_idx").on(t.conversationId, t.createdAt),
  ]
);

/** Per-organization access selection for the read-only workspace Copilot. */
export const copilotSettings = pgTable("copilot_settings", {
  organizationId: varchar("organization_id", { length: 255 })
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  accessMode: varchar("access_mode", { length: 20 }).notNull().default("selected"),
  dataSources: jsonb("data_sources").notNull().default(
    sql`'["metrics","pipeline","contacts","agenda"]'::jsonb`
  ),
  updatedBy: varchar("updated_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** Qué puede hacer la IA de apoyo en este negocio. Sin fila vale lo de `lib/assistant/capabilities.ts`. */
export const assistantCapability = pgTable(
  "assistant_capability",
  {
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    capability: varchar("capability", { length: 40 }).notNull(),
    level: varchar("level", { length: 16 }).notNull(),
    updatedBy: varchar("updated_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.capability] })]
);

/** Lo que la IA de apoyo propuso o hizo, a petición de quién y cómo terminó. */
export const assistantAction = pgTable(
  "assistant_action",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messageId: varchar("message_id", { length: 255 }).references(() => copilotMessage.id, { onDelete: "set null" }),
    capability: varchar("capability", { length: 40 }).notNull(),
    action: varchar("action", { length: 40 }).notNull(),
    args: jsonb("args").notNull(),
    summary: text("summary").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    result: text("result"),
    resultRef: varchar("result_ref", { length: 255 }),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("assistant_action_org_capability_idx").on(t.organizationId, t.capability, t.updatedAt),
    index("assistant_action_message_idx").on(t.messageId),
    index("assistant_action_user_idx").on(t.userId),
  ]
);

/**
 * Insights diarios de campañas de anuncios (Meta Ads), sincronizados por el
 * poller. Guarda componentes atómicos (gasto, impresiones, alcance, clics,
 * conversiones y métricas de video/reels); las razones (CTR, CPC, CPM, ROAS,
 * frecuencia, retención) se recalculan al consultar para que la agregación por
 * selección múltiple sea correcta.
 */
export const campaignInsight = pgTable(
  "campaign_insight",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    platform: varchar("platform", { length: 30 }).notNull().default("meta_ads"),
    campaignExternalId: varchar("campaign_external_id", { length: 255 }).notNull(),
    campaignName: varchar("campaign_name", { length: 500 }),
    campaignObjective: varchar("campaign_objective", { length: 100 }),
    status: varchar("status", { length: 30 }),
    dateStart: date("date_start"),
    dateStop: date("date_stop"),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    spendCents: bigint("spend_cents", { mode: "number" }).notNull().default(0),
    impressions: bigint("impressions", { mode: "number" }).notNull().default(0),
    reach: bigint("reach", { mode: "number" }).notNull().default(0),
    clicks: bigint("clicks", { mode: "number" }).notNull().default(0),
    uniqueClicks: bigint("unique_clicks", { mode: "number" }).notNull().default(0),
    conversions: bigint("conversions", { mode: "number" }).notNull().default(0),
    conversionValueCents: bigint("conversion_value_cents", { mode: "number" }).notNull().default(0),
    videoViews: bigint("video_views", { mode: "number" }).notNull().default(0),
    thruplay: bigint("thruplay", { mode: "number" }).notNull().default(0),
    avgWatchTimeMs: bigint("avg_watch_time_ms", { mode: "number" }).notNull().default(0),
    videoP25: bigint("video_p25", { mode: "number" }).notNull().default(0),
    videoP50: bigint("video_p50", { mode: "number" }).notNull().default(0),
    videoP75: bigint("video_p75", { mode: "number" }).notNull().default(0),
    videoP100: bigint("video_p100", { mode: "number" }).notNull().default(0),
    videoPlays: bigint("video_plays", { mode: "number" }).notNull().default(0),
    uniqueVideoViews: bigint("unique_video_views", { mode: "number" }).notNull().default(0),
    videoPlays2s: bigint("video_plays_2s", { mode: "number" }).notNull().default(0),
    actions: jsonb("actions"),
    raw: jsonb("raw"),
    syncedAt: timestamp("synced_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("campaign_insight_org_platform_camp_day_uq")
      .on(t.organizationId, t.platform, t.campaignExternalId, t.dateStart),
    index("campaign_insight_org_date_idx").on(t.organizationId, t.dateStart),
  ]
);

/**
 * Comentarios públicos de publicaciones (Instagram / Facebook / TikTok),
 * sincronizados por el poller de `comments`. Cada comentario es un mensaje
 * entrante en la conversación del autor sobre ese post (hebra por autor/post).
 * `externalCommentId` es la llave de idempotencia del poller (mismo criterio
 * que `reviewName` en Google Business).
 */
export const socialComment = pgTable(
  "social_comment",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Plataforma de origen: "instagram" | "messenger" | "tiktok". */
    platform: varchar("platform", { length: 20 }).notNull(),
    /** Id del comentario en la plataforma. */
    externalCommentId: varchar("external_comment_id", { length: 255 }).notNull(),
    /** Id de la publicación (media de IG / post de la página). */
    postExternalId: varchar("post_external_id", { length: 255 }).notNull(),
    postCaption: varchar("post_caption", { length: 500 }),
    /** Id del autor del comentario (ig userId / PSID de la página). */
    authorExternalId: varchar("author_external_id", { length: 255 }).notNull(),
    authorName: varchar("author_name", { length: 255 }),
    body: text("body").notNull(),
    /** Comentario padre cuando es una respuesta dentro de la misma hebra. */
    parentExternalId: varchar("parent_external_id", { length: 255 }),
    commentTime: timestamp("comment_time").notNull(),
    /** Reply público del negocio (null = sin responder). */
    replyText: text("reply_text"),
    repliedAt: timestamp("replied_at"),
    raw: jsonb("raw"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("social_comment_org_ext_uq").on(t.organizationId, t.externalCommentId),
    index("social_comment_org_platform_post_idx").on(t.organizationId, t.platform, t.postExternalId),
  ]
);

/* ============================================================
 * Inteligencia de mercado (bandera INTEL)
 *
 * Todas las tablas del módulo son org-scoped (Constitución III): el dato de
 * mercado se captura por instancia/organización, sin excepciones de datos
 * "globales". Secretos cifrados AES-256-GCM (triple cipher/iv/tag), mismo
 * patrón que google_business_credentials.
 * ============================================================ */

/**
 * Credenciales del módulo de inteligencia. Cada proveedor es independiente:
 * SerpApi y Apify para Google Trends, DENUE para INEGI, YouTube opcional.
 * Secretos cifrados AES-256-GCM (triple cipher/iv/tag). YouTubeKey* ahora
 * es opcional: no se exige para configurar SerpApi/Apify/INEGI.
 */
export const intelCredentials = pgTable(
  "intel_credentials",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // YouTube (opcional)
    youtubeKeyCipher: text("youtube_key_cipher"),
    youtubeKeyIv: text("youtube_key_iv"),
    youtubeKeyTag: text("youtube_key_tag"),
    // INEGI DENUE
    denueTokenCipher: text("denue_token_cipher"),
    denueTokenIv: text("denue_token_iv"),
    denueTokenTag: text("denue_token_tag"),
    // SerpApi (Google Trends principal)
    serpapiKeyCipher: text("serpapi_key_cipher"),
    serpapiKeyIv: text("serpapi_key_iv"),
    serpapiKeyTag: text("serpapi_key_tag"),
    serpapiStatus: varchar("serpapi_status", { length: 20 }),
    serpapiLastTestAt: timestamp("serpapi_last_test_at"),
    serpapiLastSyncAt: timestamp("serpapi_last_sync_at"),
    serpapiQueriesUsed: integer("serpapi_queries_used").notNull().default(0),
    // Apify (Google Trends respaldo)
    apifyTokenCipher: text("apify_token_cipher"),
    apifyTokenIv: text("apify_token_iv"),
    apifyTokenTag: text("apify_token_tag"),
    apifyActorId: varchar("apify_actor_id", { length: 255 }),
    apifyStatus: varchar("apify_status", { length: 20 }),
    apifyLastTestAt: timestamp("apify_last_test_at"),
    apifyLastSyncAt: timestamp("apify_last_sync_at"),
    apifyQueriesUsed: integer("apify_queries_used").notNull().default(0),
    /** Último ingest exitoso (fuente YouTube legacy). */
    lastIngestAt: timestamp("last_ingest_at"),
    status: varchar("status", { length: 20 }).notNull().default("connected"),
    // Estado de pruebas en vivo por fuente (distingue "guardado" de "conectado")
    youtubeLastTestAt: timestamp("youtube_last_test_at"),
    youtubeStatus: varchar("youtube_status", { length: 20 }),
    denueLastTestAt: timestamp("denue_last_test_at"),
    denueStatus: varchar("denue_status", { length: 20 }),
    // Google Trends (ADR-001): habilitado por org + estado de la última prueba
    gtEnabled: boolean("gt_enabled").notNull().default(false),
    gtLastSyncAt: timestamp("gt_last_sync_at"),
    gtStatus: varchar("gt_status", { length: 20 }),
    gtLastTestAt: timestamp("gt_last_test_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("intel_credentials_org_uq").on(t.organizationId)]
);

/** Término/nicho monitoreado. `keywords` = JSON array de strings. */
export const intelTerm = pgTable(
  "intel_term",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    /** JSON array de palabras clave (minúsculas) con las que se matchean videos. */
    keywords: jsonb("keywords").$type<string[]>().notNull(),
    /** ISO 3166-1 alpha-2 del geo monitoreado. */
    geo: varchar("geo", { length: 2 }).notNull().default("MX"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("intel_term_org_name_uq").on(t.organizationId, t.name),
    index("intel_term_org_active_idx").on(t.organizationId, t.active),
  ]
);

/**
 * Snapshot diario por término: agregados del matching del día.
 * `day` es "YYYY-MM-DD" (UTC) para dedupe determinista.
 */
export const intelSnapshot = pgTable(
  "intel_snapshot",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    termId: varchar("term_id", { length: 255 })
      .notNull()
      .references(() => intelTerm.id, { onDelete: "cascade" }),
    /** Día UTC del snapshot, formato "YYYY-MM-DD". */
    day: varchar("day", { length: 10 }).notNull(),
    /** Suma de vistas de los videos coincidentes del día (proxy de interés). */
    value: bigint("value", { mode: "number" }).notNull(),
    /** Videos coincidentes del día. */
    videoCount: integer("video_count").notNull().default(0),
    /** Origen del dato: "youtube_mostpopular". */
    source: varchar("source", { length: 40 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("intel_snapshot_term_day_uq").on(t.termId, t.day),
    index("intel_snapshot_org_day_idx").on(t.organizationId, t.day),
    index("intel_snapshot_org_term_idx").on(t.organizationId, t.termId),
  ]
);

/** Videos coincidentes capturados por ingest (muestra cruda del snapshot). */
export const intelVideo = pgTable(
  "intel_video",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    termId: varchar("term_id", { length: 255 })
      .notNull()
      .references(() => intelTerm.id, { onDelete: "cascade" }),
    /** Id del video en YouTube. */
    videoId: varchar("video_id", { length: 40 }).notNull(),
    title: varchar("title", { length: 300 }),
    views: bigint("views", { mode: "number" }).notNull().default(0),
    likes: bigint("likes", { mode: "number" }).notNull().default(0),
    /** Duración en segundos (contentDetails del API). */
    durationSeconds: integer("duration_seconds"),
    /** Fecha de publicación del video. */
    publishedAt: timestamp("published_at"),
    channelTitle: varchar("channel_title", { length: 200 }),
    /** Día UTC de captura, "YYYY-MM-DD". */
    day: varchar("day", { length: 10 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("intel_video_term_video_day_uq").on(t.termId, t.videoId, t.day),
    index("intel_video_org_term_idx").on(t.organizationId, t.termId, t.day),
  ]
);

/** Historial de búsquedas del motor (UX + métrica de uso del módulo). */
export const intelSearchLog = pgTable(
  "intel_search_log",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    query: varchar("query", { length: 200 }).notNull(),
    /** Término con el que se resolvió la búsqueda (null si no hubo match). */
    termId: varchar("term_id", { length: 255 }).references(() => intelTerm.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("intel_search_log_org_idx").on(t.organizationId, t.createdAt)]
);

/**
 * Conteo de establecimientos DENUE por estado y día (competencia por
 * geografía). `censored` = la ventana devolvió 10 registros: el total real
 * es ≥10 (la API no entrega el total exacto).
 */
export const intelGeoSnapshot = pgTable(
  "intel_geo_snapshot",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    termId: varchar("term_id", { length: 255 })
      .notNull()
      .references(() => intelTerm.id, { onDelete: "cascade" }),
    /** Clave INEGI de la entidad federativa, "01"…"32". */
    state: varchar("state", { length: 2 }).notNull(),
    count: integer("count").notNull(),
    censored: boolean("censored").notNull().default(false),
    /** Día UTC del conteo, formato "YYYY-MM-DD". */
    day: varchar("day", { length: 10 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("intel_geo_term_state_day_uq").on(t.termId, t.state, t.day),
    index("intel_geo_org_day_idx").on(t.organizationId, t.day),
    index("intel_geo_org_term_idx").on(t.organizationId, t.termId),
  ]
);

/**
 * Snapshot diario de Google Trends por término (índice 0–100, escala GT).
 * Se separa de `intel_snapshot` (vistas YouTube, bigint) porque la escala es
 * distinta y así el fallback YouTube→GT es explícito en la UI.
 */
export const intelGtSnapshot = pgTable(
  "intel_gt_snapshot",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    termId: varchar("term_id", { length: 255 })
      .notNull()
      .references(() => intelTerm.id, { onDelete: "cascade" }),
    /** Día UTC "YYYY-MM-DD". */
    day: varchar("day", { length: 10 }).notNull(),
    /** Índice 0–100 de Google Trends (100 = máximo de la ventana). */
    value: integer("value").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("intel_gt_snapshot_term_day_uq").on(t.termId, t.day),
    index("intel_gt_snapshot_org_term_idx").on(t.organizationId, t.termId),
  ]
);

/** Interés por subregión (estado) de Google Trends, índice 0–100. */
export const intelGtRegion = pgTable(
  "intel_gt_region",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    termId: varchar("term_id", { length: 255 })
      .notNull()
      .references(() => intelTerm.id, { onDelete: "cascade" }),
    /** Clave INEGI de la entidad, "01"…"32". */
    state: varchar("state", { length: 2 }).notNull(),
    /** Índice 0–100 (100 = estado con más interés). */
    value: integer("value").notNull(),
    day: varchar("day", { length: 10 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("intel_gt_region_term_state_day_uq").on(t.termId, t.state, t.day),
    index("intel_gt_region_org_term_idx").on(t.organizationId, t.termId),
  ]
);

/**
 * Temas y consultas relacionados de Google Trends.
 * `isBreakout` = Google lo marcó «breakout» (rising); la UI lo muestra como
 * «Aumento puntual» sin % (denominador ~0).
 *
 * `list` distingue las dos listas que Google muestra por separado («Principal»
 * con índice 0–100 y «Subiendo» con % de alza). Sin ella, el mismo tema que
 * aparece en ambas se pisaba en el upsert por (término, tipo, etiqueta, día)
 * y se perdía una de las dos mediciones.
 */
export const intelGtRelated = pgTable(
  "intel_gt_related",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    termId: varchar("term_id", { length: 255 })
      .notNull()
      .references(() => intelTerm.id, { onDelete: "cascade" }),
    /** "topic" (tema) o "query" (consulta). */
    kind: varchar("kind", { length: 10 }).notNull(),
    /** "top" (índice 0–100) o "rising" (% de alza / aumento puntual). */
    list: varchar("list", { length: 10 }).notNull().default("top"),
    /** Texto del tema/consulta. */
    label: varchar("label", { length: 300 }).notNull(),
    /** Índice 0–100 (para top) o valor crudo del rising. */
    value: integer("value").notNull().default(0),
    /** Cambio % vs periodo previo; null si es breakout o sin base. */
    pct: integer("pct"),
    isBreakout: boolean("is_breakout").notNull().default(false),
    day: varchar("day", { length: 10 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("intel_gt_related_term_kind_list_label_day_uq").on(
      t.termId,
      t.kind,
      t.list,
      t.label,
      t.day
    ),
    index("intel_gt_related_org_term_idx").on(t.organizationId, t.termId),
  ]
);

/**
 * «Tendencias actuales» de Google Trends (búsquedas en tendencia, no la
 * comparación de términos). Es otra fuente: el explorador del nicho da series
 * e índices; esta tabla guarda qué se está buscando ahora mismo en el país,
 * con su volumen, hora de inicio y el desglose que Google agrupa debajo.
 *
 * `breakdown` = JSON array `[{ name, type }]` (consultas/temas del desglose).
 * No hay serie horaria: ninguna de las dos fuentes la publica, así que la
 * columna «Últimas 24 horas» de la UI muestra el % de alza, no un invento.
 */
export const intelGtTrending = pgTable(
  "intel_gt_trending",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** ISO 3166-1 alpha-2, "MX". */
    geo: varchar("geo", { length: 2 }).notNull().default("MX"),
    /** Día UTC de la lectura, "YYYY-MM-DD". */
    day: varchar("day", { length: 10 }).notNull(),
    title: varchar("title", { length: 300 }).notNull(),
    /** Volumen de búsquedas aproximado; null cuando la fuente no lo publica. */
    volume: integer("volume"),
    /** % de incremento vs la ventana previa. */
    increasePct: integer("increase_pct"),
    /** Momento en que empezó la tendencia (para «hace 5 horas»). */
    startedAt: timestamp("started_at"),
    /** Sigue activa según la fuente. */
    active: boolean("active").notNull().default(true),
    /** Categoría publicada por la fuente ("Pop culture", "Sports"…). */
    category: varchar("category", { length: 120 }),
    /** "Breakout" | "Trending" | "News" | "Popular spike"… */
    trendType: varchar("trend_type", { length: 30 }),
    breakdown: jsonb("breakdown").$type<Array<{ name: string; type?: string }>>(),
    /** serpapi | rss — declara de dónde viene la fila. */
    source: varchar("source", { length: 40 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("intel_gt_trending_org_geo_day_title_uq").on(
      t.organizationId,
      t.geo,
      t.day,
      t.title
    ),
    index("intel_gt_trending_org_geo_day_idx").on(
      t.organizationId,
      t.geo,
      t.day
    ),
  ]
);

/** Bucket atómico de rate limit compartido entre réplicas del monolito. */
export const rateLimitBucket = pgTable("rate_limit_bucket", {
  key: varchar("key", { length: 255 }).primaryKey(),
  windowStartedAt: timestamp("window_started_at").notNull(),
  count: integer("count").notNull().default(0),
  expiresAt: timestamp("expires_at").notNull(),
});

/**
 * Job asíncrono de las ingestas INTEL (todos los nichos, un término, mapa
 * DENUE). El índice único parcial sobre (org, kind, term) en estado
 * "running" es el candado anti-ingestas duplicadas: dos clics en «Actualizar»
 * comparten un solo job y no gastan dos veces la cuota.
 */
export const intelJob = pgTable(
  "intel_job",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** "gt_all" (todos los nichos) | "gt_term" (uno) | "geo" (mapa DENUE). */
    kind: varchar("kind", { length: 20 }).notNull(),
    termId: varchar("term_id", { length: 255 }).references((): AnyPgColumn => intelTerm.id, { onDelete: "set null" }),
    geo: varchar("geo", { length: 10 }),
    /** "running" | "done" | "error". */
    status: varchar("status", { length: 20 }).notNull().default("running"),
    total: integer("total").notNull().default(0),
    completed: integer("completed").notNull().default(0),
    result: jsonb("result"),
    error: text("error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [
    uniqueIndex("intel_job_active_uq")
      .on(t.organizationId, t.kind, sql`COALESCE(${t.termId}, '')`)
      .where(sql`${t.status} = 'running'`),
    index("intel_job_org_created_idx").on(t.organizationId, t.createdAt),
  ]
);

/**
 * Un prospecto descartado: la marca de «este ya no me interesa en la lista».
 *
 * Prospectos no es una tabla, es una vista sobre los mensajes entrantes
 * (`src/server/prospects/query.ts`), así que no hay fila que marcar: hace falta
 * una donde anclar el descarte. Esto es especialmente cierto para el correo,
 * cuyo remitente no tiene contacto (`email_message.contact_id` queda en NULL) y
 * por lo tanto no tenía ningún `archived_at` que ponerle.
 *
 * Se guarda la clave, no una FK al contacto: al borrar un contacto su descarte
 * puede quedarse huérfano y no pasa nada (la vista simplemente no lo
 * encuentra), mientras que una FK en cascada borraría el descarte junto con el
 * contacto y la persona reaparecería en la lista. `dismissed_by` tampoco tiene
 * FK por lo mismo: si se va el miembro, la marca sobrevive.
 */
export const prospectDismissal = pgTable(
  "prospect_dismissal",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** "contact": prospecto con ficha. "email": remitente sin ficha. */
    kind: varchar("kind", { length: 16 }).notNull(),
    /** `contact.id` o la dirección de correo en minúsculas. */
    key: varchar("key", { length: 320 }).notNull(),
    dismissedBy: varchar("dismissed_by", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("prospect_dismissal_org_kind_key_uq").on(t.organizationId, t.kind, t.key),
    index("prospect_dismissal_org_kind_idx").on(t.organizationId, t.kind),
  ]
);

/* ============================================================
 * WordPress Connect — integraciones con sitios WordPress externos
 *
 * El CRM es la autoridad: cada sitio tiene credenciales propias,
 * permisos concedidos y una bitácora. La API pública solo lee
 * inventario publicable; ninguna credencial se guarda en claro.
 * ============================================================ */

export const connectIntegration = pgTable(
  "connect_integration",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** `int_` — identificador público de la integración. */
    publicId: varchar("public_id", { length: 64 }).notNull().unique(),
    name: varchar("name", { length: 200 }).notNull(),
    siteUrl: varchar("site_url", { length: 1024 }).notNull(),
    environment: varchar("environment", { length: 20 }).notNull().default("produccion"),
    description: text("description"),
    /** Permisos concedidos por el CRM (intersección con la política de la key). */
    permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
    /** Campos autorizados para publicar; evita exponer datos internos del CRM. */
    publicFields: jsonb("public_fields").$type<string[]>().notNull().default([]),
    /** Reglas de publicación: todos | seleccionados | por operación/tipo/estado/destacados. */
    publishRules: jsonb("publish_rules").$type<Record<string, unknown>>().notNull().default({}),
    webhookUrl: varchar("webhook_url", { length: 1024 }),
    webhookSecretCipher: text("webhook_secret_cipher"),
    webhookSecretIv: varchar("webhook_secret_iv", { length: 255 }),
    webhookSecretTag: varchar("webhook_secret_tag", { length: 255 }),
    webhookEvents: jsonb("webhook_events").$type<string[]>().notNull().default([]),
    status: varchar("status", { length: 20 }).notNull().default("activa"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    lastSyncAt: timestamp("last_sync_at"),
  },
  (t) => [
    uniqueIndex("connect_integration_org_public_uq").on(t.organizationId, t.publicId),
    index("connect_integration_org_idx").on(t.organizationId),
  ]
);

export const connectApiKey = pgTable(
  "connect_api_key",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    integrationId: varchar("integration_id", { length: 255 })
      .notNull()
      .references(() => connectIntegration.id, { onDelete: "cascade" }),
    /** Prefijo visible para identificar la key sin revelarla. */
    keyPrefix: varchar("key_prefix", { length: 32 }).notNull(),
    /** SHA-256 de la key; el valor completo solo se muestra al crearla. */
    keyHash: varchar("key_hash", { length: 64 }).notNull().unique(),
    secretHash: varchar("secret_hash", { length: 64 }),
    name: varchar("name", { length: 120 }).notNull().default("Principal"),
    permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
    expiresAt: timestamp("expires_at"),
    revokedAt: timestamp("revoked_at"),
    lastUsedAt: timestamp("last_used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("connect_api_key_hash_idx").on(t.keyHash),
    index("connect_api_key_integration_idx").on(t.integrationId),
  ]
);

/** Token de sesión individual emitido por el CRM para un usuario de WordPress Connect. */
export const connectUserToken = pgTable(
  "connect_user_token",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    integrationId: varchar("integration_id", { length: 255 })
      .notNull()
      .references(() => connectIntegration.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** SHA-256 del token; el valor completo solo se entrega al usuario una vez. */
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    expiresAt: timestamp("expires_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    lastUsedAt: timestamp("last_used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("connect_user_token_hash_idx").on(t.tokenHash),
    index("connect_user_token_integration_user_idx").on(t.integrationId, t.userId),
  ]
);

export const connectEvent = pgTable(
  "connect_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    integrationId: varchar("integration_id", { length: 255 })
      .notNull()
      .references(() => connectIntegration.id, { onDelete: "cascade" }),
    eventType: varchar("event_type", { length: 100 }).notNull(),
    /** ID de evento del CRM: dedup e idempotencia por integración. */
    idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: varchar("status", { length: 20 }).notNull().default("pendiente"),
    attempts: integer("attempts").notNull().default(0),
    lastStatusCode: integer("last_status_code"),
    lastError: text("last_error"),
    nextRetryAt: timestamp("next_retry_at"),
    deliveredAt: timestamp("delivered_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("connect_event_dedup_uq").on(t.integrationId, t.idempotencyKey),
    index("connect_event_integration_idx").on(t.integrationId, t.createdAt),
    index("connect_event_status_idx").on(t.status, t.nextRetryAt),
  ]
);

export const connectAudit = pgTable(
  "connect_audit",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    integrationId: varchar("integration_id", { length: 255 }),
    method: varchar("method", { length: 12 }).notNull(),
    endpoint: varchar("endpoint", { length: 255 }).notNull(),
    statusCode: integer("status_code").notNull(),
    permission: varchar("permission", { length: 80 }),
    durationMs: integer("duration_ms").notNull().default(0),
    detail: varchar("detail", { length: 500 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("connect_audit_org_created_idx").on(t.organizationId, t.createdAt),
    index("connect_audit_integration_idx").on(t.integrationId, t.createdAt),
  ]
);

/** Sitio externo conectado al inventario de TODOS los negocios (0145). */
export const globalChannel = pgTable(
  "global_channel",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    /** Siempre el negocio principal: es quien administra el canal. */
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    siteUrl: varchar("site_url", { length: 1024 }).notNull(),
    keyPrefix: varchar("key_prefix", { length: 32 }).notNull(),
    /** SHA-256 de la clave; el valor completo solo se muestra al crearla. */
    keyHash: varchar("key_hash", { length: 64 }).notNull(),
    /** scrypt (`better-auth/crypto`), nunca texto plano. */
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("activo"),
    /** Contacto, redes y servicios que muestra el sitio. Público por definición. */
    settings: jsonb("settings").$type<SiteSettings>().notNull().default({}),
    lastSyncAt: timestamp("last_sync_at"),
    lastOrigin: varchar("last_origin", { length: 255 }),
    lastInstanceCount: integer("last_instance_count").notNull().default(0),
    lastPropertyCount: integer("last_property_count").notNull().default(0),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("global_channel_key_hash_uq").on(t.keyHash),
    index("global_channel_org_idx").on(t.organizationId, t.createdAt),
  ]
);

/**
 * Selección del canal. Sin regla, todo entra. `product_id` NULL = regla del
 * negocio completo; con producto, manda sobre la regla de su negocio.
 */
export const globalChannelRule = pgTable(
  "global_channel_rule",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    /** El negocio al que aplica la regla (no el dueño del canal). */
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    channelId: varchar("channel_id", { length: 255 })
      .notNull()
      .references(() => globalChannel.id, { onDelete: "cascade" }),
    productId: varchar("product_id", { length: 255 }).references(() => catalogProduct.id, { onDelete: "cascade" }),
    included: boolean("included").notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("global_channel_rule_org_uq").on(t.channelId, t.organizationId).where(sql`${t.productId} IS NULL`),
    uniqueIndex("global_channel_rule_product_uq").on(t.channelId, t.productId).where(sql`${t.productId} IS NOT NULL`),
  ]
);

/** Toques por artículo en el sitio. Solo un total: nada de quien toca. */
export const globalChannelClick = pgTable(
  "global_channel_click",
  {
    /** El negocio dueño del artículo. */
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    channelId: varchar("channel_id", { length: 255 })
      .notNull()
      .references(() => globalChannel.id, { onDelete: "cascade" }),
    productId: varchar("product_id", { length: 255 })
      .notNull()
      .references(() => catalogProduct.id, { onDelete: "cascade" }),
    total: integer("total").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.productId] })]
);

/** Bitácora del canal: sincronizaciones, leads, rechazos y cambios del panel. */
export const globalChannelEvent = pgTable(
  "global_channel_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    channelId: varchar("channel_id", { length: 255 })
      .notNull()
      .references(() => globalChannel.id, { onDelete: "cascade" }),
    action: varchar("action", { length: 40 }).notNull(),
    statusCode: integer("status_code").notNull().default(200),
    origin: varchar("origin", { length: 255 }),
    detail: varchar("detail", { length: 500 }).notNull().default(""),
    /** Id del envío que manda la web: un reintento no registra el lead dos veces. */
    requestId: varchar("request_id", { length: 128 }),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("global_channel_event_request_uq").on(t.channelId, t.requestId).where(sql`${t.requestId} IS NOT NULL`),
    index("global_channel_event_channel_idx").on(t.channelId, t.createdAt),
  ]
);

export const contractDocument = pgTable(
  "contract_document",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    title: varchar("title", { length: 255 }).notNull(),
    /** Operación que ampara. */
    closingId: varchar("closing_id", { length: 255 }).references((): AnyPgColumn => closing.id, { onDelete: "set null" }),
    template: varchar("template", { length: 80 }).notNull().default("corretaje"),
    campos: jsonb("campos").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("contract_document_org_created_idx").on(t.organizationId, t.createdAt)]
);

/**
 * Configuración cifrada de respaldos externos de la instancia (Drive + Sheets).
 * Una sola fila ('default'); los secretos se cifran con AES-256-GCM en reposo.
 */
export const saasBackupConfig = pgTable("saas_backup_config", {
  id: varchar("id", { length: 255 }).primaryKey(),
  ownerUserId: varchar("owner_user_id", { length: 255 })
    .notNull()
    .references(() => user.id, { onDelete: "restrict" }),
  // Sin uso desde 0146: una cuenta de servicio no puede guardar en un Drive personal.
  serviceAccountCipher: text("service_account_cipher"),
  serviceAccountIv: varchar("service_account_iv", { length: 32 }),
  serviceAccountTag: varchar("service_account_tag", { length: 32 }),
  oauthClientId: varchar("oauth_client_id", { length: 255 }),
  // `sealSecret`: cifrado AES-256-GCM autocontenido.
  oauthClientSecret: text("oauth_client_secret"),
  oauthRefreshToken: text("oauth_refresh_token"),
  driveFolderId: varchar("drive_folder_id", { length: 255 }).notNull(),
  spreadsheetId: varchar("spreadsheet_id", { length: 255 }).notNull(),
  stagingDatabaseCipher: text("staging_database_cipher"),
  stagingDatabaseIv: varchar("staging_database_iv", { length: 32 }),
  stagingDatabaseTag: varchar("staging_database_tag", { length: 32 }),
  retentionDays: integer("retention_days").notNull().default(30),
  enabled: boolean("enabled").notNull().default(false),
  // Última vez que corrió el ejecutor externo (GitHub Actions), si se usa.
  externalRunnerAt: timestamp("external_runner_at"),
  lastDailyAt: timestamp("last_daily_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** Historial verificable de cada respaldo cifrado y su prueba de restauración. */
export const saasBackupRun = pgTable(
  "saas_backup_run",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    kind: varchar("kind", { length: 16 }).notNull(),
    status: varchar("status", { length: 20 }).notNull(),
    sha256: varchar("sha256", { length: 64 }),
    plaintextBytes: bigint("plaintext_bytes", { mode: "number" }),
    ciphertextBytes: bigint("ciphertext_bytes", { mode: "number" }),
    driveFileId: varchar("drive_file_id", { length: 255 }),
    driveWebViewLink: text("drive_web_view_link"),
    sheetRow: integer("sheet_row"),
    verifiedAt: timestamp("verified_at"),
    restoreTestedAt: timestamp("restore_tested_at"),
    failureCode: varchar("failure_code", { length: 64 }),
    failureMessage: text("failure_message"),
    actorUserId: varchar("actor_user_id", { length: 255 }),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("saas_backup_run_created_idx").on(t.createdAt),
    index("saas_backup_run_status_idx").on(t.status),
  ]
);

/** Durable queue for manual/daily backups and isolated restore tests. */
export const saasBackupJob = pgTable(
  "saas_backup_job",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    kind: varchar("kind", { length: 20 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("queued"),
    backupRunId: varchar("backup_run_id", { length: 255 }).references(() => saasBackupRun.id, { onDelete: "set null" }),
    idempotencyKey: varchar("idempotency_key", { length: 120 }),
    activeKey: varchar("active_key", { length: 160 }),
    actorUserId: varchar("actor_user_id", { length: 255 }).notNull(),
    stage: varchar("stage", { length: 40 }).notNull().default("queued"),
    progress: integer("progress").notNull().default(0),
    result: jsonb("result"),
    failureCode: varchar("failure_code", { length: 64 }),
    failureMessage: text("failure_message"),
    attempts: integer("attempts").notNull().default(0),
    heartbeatAt: timestamp("heartbeat_at"),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("saas_backup_job_idempotency_uq").on(t.idempotencyKey).where(sql`${t.idempotencyKey} IS NOT NULL`),
    uniqueIndex("saas_backup_job_active_uq").on(t.activeKey).where(sql`${t.activeKey} IS NOT NULL`),
    index("saas_backup_job_queue_idx").on(t.status, t.createdAt),
  ]
);

/* ============================================================
 * Centro de notificaciones (0166, specs/025)
 *
 * `scope = 'plataforma'` son los avisos de toda la instancia: viven en el
 * negocio principal y solo los ve el dueño de la instancia, nunca sus
 * administradores. Toda lectura debe filtrar por `scope`.
 * ============================================================ */

const orgRef = () => varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" });
const scopeColumn = () => varchar("scope", { length: 12 }).$type<Scope>().notNull().default("empresa");

export const alertRule = pgTable(
  "alert_rule",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: orgRef(),
    scope: scopeColumn(),
    /** Regla que trae el CRM. Se puede apagar y ajustar, no borrar. */
    systemKey: varchar("system_key", { length: 60 }),
    name: varchar("name", { length: 120 }).notNull(),
    description: varchar("description", { length: 500 }),
    eventType: varchar("event_type", { length: 60 }).notNull(),
    match: varchar("match", { length: 3 }).$type<"all" | "any">().notNull().default("all"),
    conditions: jsonb("conditions").$type<RuleCondition[]>().notNull().default([]),
    /** Solo eventos que se revisan por tiempo («sin respuesta 15 minutos»). */
    thresholdMinutes: integer("threshold_minutes"),
    minCount: integer("min_count").notNull().default(1),
    windowMinutes: integer("window_minutes"),
    priority: varchar("priority", { length: 12 }).$type<Priority>().notNull(),
    recipients: jsonb("recipients").$type<RuleRecipients>().notNull(),
    /** Texto propio; vacío = el del CRM. Acepta {nombre} y {detalle}. */
    titleText: varchar("title_text", { length: 120 }),
    bodyText: varchar("body_text", { length: 300 }),
    schedule: jsonb("schedule").$type<NotificationSchedule>(),
    /** Además de la campana, por dónde sale (migración 0176). */
    channels: jsonb("channels").$type<RuleChannel[]>().notNull().default(["email", "push"]),
    cooldownMinutes: integer("cooldown_minutes").notNull().default(30),
    maxPerDay: integer("max_per_day").notNull().default(20),
    active: boolean("active").notNull().default(true),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    updatedBy: varchar("updated_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("alert_rule_org_system_uq").on(t.organizationId, t.systemKey),
    index("alert_rule_org_event_idx").on(t.organizationId, t.eventType),
    check("alert_rule_scope_check", sql`${t.scope} in ('empresa', 'plataforma')`),
    check("alert_rule_match_check", sql`${t.match} in ('all', 'any')`),
    check("alert_rule_priority_check", sql`${t.priority} in ('informativa', 'baja', 'media', 'alta', 'critica')`),
  ]
);

/** Último aviso de una regla sobre un mismo registro: sostiene la espera entre avisos. */
export const alertRuleState = pgTable(
  "alert_rule_state",
  {
    ruleId: varchar("rule_id", { length: 255 }).notNull().references(() => alertRule.id, { onDelete: "cascade" }),
    subjectKey: varchar("subject_key", { length: 255 }).notNull(),
    organizationId: orgRef(),
    lastNotifiedAt: timestamp("last_notified_at"),
    suppressed: integer("suppressed").notNull().default(0),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "alert_rule_state_pk", columns: [t.ruleId, t.subjectKey] })]
);

/** Registro durable de eventos y cola del motor de reglas. */
export const appEvent = pgTable(
  "app_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: orgRef(),
    scope: scopeColumn(),
    type: varchar("type", { length: 60 }).notNull(),
    category: varchar("category", { length: 20 }).notNull(),
    severity: varchar("severity", { length: 12 }).$type<Priority>().notNull().default("informativa"),
    sensitivity: varchar("sensitivity", { length: 12 }).$type<"normal" | "restringida">().notNull().default("normal"),
    subjectType: varchar("subject_type", { length: 30 }),
    subjectId: varchar("subject_id", { length: 255 }),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    /** Eventos por tiempo: la única regla a la que pertenecen. */
    ruleId: varchar("rule_id", { length: 255 }).references(() => alertRule.id, { onDelete: "cascade" }),
    /** Lista cerrada de datos: nunca textos de mensajes, contraseñas ni claves. */
    data: jsonb("data").$type<Record<string, string | number | boolean | null>>().notNull().default({}),
    correlationId: varchar("correlation_id", { length: 255 }),
    dedupeKey: varchar("dedupe_key", { length: 255 }),
    status: varchar("status", { length: 12 }).$type<"pending" | "processed" | "failed">().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    runAt: timestamp("run_at").notNull().defaultNow(),
    lastError: varchar("last_error", { length: 500 }),
    /** Quién lo originó: crm, meta, google, web. */
    source: varchar("source", { length: 40 }).notNull().default("crm"),
    /** Cuándo pasó en su origen; `created_at` es cuándo lo recibió el CRM. */
    occurredAt: timestamp("occurred_at"),
    errorHistory: jsonb("error_history").$type<{ at: string; error: string }[]>().notNull().default([]),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    processedAt: timestamp("processed_at"),
  },
  (t) => [
    uniqueIndex("app_event_dedupe_uq").on(t.organizationId, t.dedupeKey),
    index("app_event_pending_idx").on(t.runAt).where(sql`${t.status} = 'pending'`),
    index("app_event_org_type_idx").on(t.organizationId, t.type, t.createdAt),
    index("app_event_created_idx").on(t.createdAt),
    check("app_event_scope_check", sql`${t.scope} in ('empresa', 'plataforma')`),
    check("app_event_status_check", sql`${t.status} in ('pending', 'processed', 'failed')`),
  ]
);

/** Aviso de una persona. No se muestra hasta que su entrega pone `delivered_at`. */
export const notification = pgTable(
  "notification",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: orgRef(),
    scope: scopeColumn(),
    userId: varchar("user_id", { length: 255 }).notNull().references(() => user.id, { onDelete: "cascade" }),
    ruleId: varchar("rule_id", { length: 255 }).references(() => alertRule.id, { onDelete: "set null" }),
    /** Sin FK: el aviso vive más que el evento que lo produjo. */
    eventId: varchar("event_id", { length: 255 }).notNull(),
    eventType: varchar("event_type", { length: 60 }).notNull(),
    module: varchar("module", { length: 30 }).notNull(),
    priority: varchar("priority", { length: 12 }).$type<Priority>().notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    body: varchar("body", { length: 500 }),
    href: varchar("href", { length: 300 }),
    subjectType: varchar("subject_type", { length: 30 }),
    subjectId: varchar("subject_id", { length: 255 }),
    /** El título lleva el nombre del cliente: si se borra el contacto, se va el aviso. */
    contactId: varchar("contact_id", { length: 255 }).references(() => contact.id, { onDelete: "cascade" }),
    occurrences: integer("occurrences").notNull().default(1),
    deliveredAt: timestamp("delivered_at"),
    readAt: timestamp("read_at"),
    /** La persona lo borró de su lista; el historial de envíos lo conserva. */
    dismissedAt: timestamp("dismissed_at"),
    /** Lo abrió tocando el aviso en su celular (migración 0176). */
    pushOpenedAt: timestamp("push_opened_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("notification_event_rule_user_uq").on(t.eventId, t.ruleId, t.userId),
    index("notification_user_idx").on(t.userId, t.organizationId, t.deliveredAt),
    index("notification_org_idx").on(t.organizationId, t.createdAt),
    index("notification_contact_idx").on(t.contactId),
    check("notification_scope_check", sql`${t.scope} in ('empresa', 'plataforma')`),
    check("notification_priority_check", sql`${t.priority} in ('informativa', 'baja', 'media', 'alta', 'critica')`),
  ]
);

/** Cola e historial de envíos, uno por canal. */
export const notificationDelivery = pgTable(
  "notification_delivery",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: orgRef(),
    notificationId: varchar("notification_id", { length: 255 }).notNull().references(() => notification.id, { onDelete: "cascade" }),
    channel: varchar("channel", { length: 20 }).notNull(),
    status: varchar("status", { length: 12 })
      .$type<"PENDING" | "PROCESSING" | "SENT" | "FAILED" | "RETRYING" | "CANCELLED">()
      .notNull()
      .default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    /** También es el vencimiento del turno mientras está en PROCESSING. */
    nextAttemptAt: timestamp("next_attempt_at").notNull().defaultNow(),
    lastError: varchar("last_error", { length: 500 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    sentAt: timestamp("sent_at"),
  },
  (t) => [
    uniqueIndex("notification_delivery_channel_uq").on(t.notificationId, t.channel),
    index("notification_delivery_due_idx").on(t.nextAttemptAt).where(sql`${t.status} in ('PENDING', 'PROCESSING', 'RETRYING')`),
    index("notification_delivery_org_idx").on(t.organizationId, t.createdAt),
    check("notification_delivery_status_check", sql`${t.status} in ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'RETRYING', 'CANCELLED')`),
  ]
);

export const notificationPreference = pgTable(
  "notification_preference",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: orgRef(),
    userId: varchar("user_id", { length: 255 }).notNull().references(() => user.id, { onDelete: "cascade" }),
    minPriority: varchar("min_priority", { length: 12 }).$type<Priority>().notNull().default("informativa"),
    mutedModules: jsonb("muted_modules").$type<string[]>().notNull().default([]),
    /** Horario en que quiere recibir avisos; null = a cualquier hora. */
    schedule: jsonb("schedule").$type<NotificationSchedule>(),
    /** Eventos que no quiere en ningún canal. */
    mutedEvents: jsonb("muted_events").$type<EventType[]>().notNull().default([]),
    /** Lo que quiere en su celular; null = lo de fábrica (migración 0176). */
    push: jsonb("push").$type<PushPreferences>(),
    /** null = la hora del negocio. */
    timezone: varchar("timezone", { length: 64 }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("notification_preference_user_uq").on(t.organizationId, t.userId)]
);

export const notificationGroup = pgTable(
  "notification_group",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: orgRef(),
    systemKey: varchar("system_key", { length: 40 }),
    name: varchar("name", { length: 80 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("notification_group_org_name_uq").on(t.organizationId, t.name),
    uniqueIndex("notification_group_org_system_uq").on(t.organizationId, t.systemKey),
  ]
);

export const notificationGroupMember = pgTable(
  "notification_group_member",
  {
    groupId: varchar("group_id", { length: 255 }).notNull().references(() => notificationGroup.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 }).notNull().references(() => user.id, { onDelete: "cascade" }),
    organizationId: orgRef(),
  },
  (t) => [primaryKey({ name: "notification_group_member_pk", columns: [t.groupId, t.userId] })]
);

/** Control de proyectos (migración 0170). */
export const projectSubtask = pgTable("project_subtask", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  taskId: varchar("task_id", { length: 255 }).notNull().references(() => projectTask.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }).notNull(),
  done: boolean("done").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("project_subtask_task_idx").on(t.taskId)]);

export const projectTaskDependency = pgTable("project_task_dependency", {
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  taskId: varchar("task_id", { length: 255 }).notNull().references(() => projectTask.id, { onDelete: "cascade" }),
  dependsOnId: varchar("depends_on_id", { length: 255 }).notNull().references(() => projectTask.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.taskId, t.dependsOnId] }), index("project_task_dependency_on_idx").on(t.dependsOnId)]);

export const projectTimeEntry = pgTable("project_time_entry", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  projectId: varchar("project_id", { length: 255 }).notNull().references(() => project.id, { onDelete: "cascade" }),
  taskId: varchar("task_id", { length: 255 }).references(() => projectTask.id, { onDelete: "set null" }),
  userId: varchar("user_id", { length: 255 }).notNull(),
  startedAt: timestamp("started_at").notNull(),
  endedAt: timestamp("ended_at"),
  minutes: integer("minutes").notNull().default(0),
  note: varchar("note", { length: 255 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  index("project_time_entry_project_idx").on(t.projectId, t.startedAt.desc()),
  uniqueIndex("project_time_entry_running_uq").on(t.organizationId, t.userId).where(sql`${t.endedAt} IS NULL`),
]);

export const projectBudget = pgTable("project_budget", {
  projectId: varchar("project_id", { length: 255 }).primaryKey().references(() => project.id, { onDelete: "cascade" }),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  amountCents: money("amount_cents"),
  minutes: integer("minutes"),
  hourlyCostCents: money("hourly_cost_cents"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const projectDelivery = pgTable("project_delivery", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  projectId: varchar("project_id", { length: 255 }).notNull().references(() => project.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }).notNull(),
  note: text("note"),
  link: varchar("link", { length: 1024 }),
  status: varchar("status", { length: 20 }).notNull().default("en_revision"),
  createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  respondedAt: timestamp("responded_at"),
  responderName: varchar("responder_name", { length: 120 }),
  responseComment: text("response_comment"),
  responseSource: varchar("response_source", { length: 20 }),
}, (t) => [index("project_delivery_project_idx").on(t.projectId, t.createdAt.desc())]);

export const projectSurvey = pgTable("project_survey", {
  projectId: varchar("project_id", { length: 255 }).primaryKey().references(() => project.id, { onDelete: "cascade" }),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  contactId: varchar("contact_id", { length: 255 }).references(() => contact.id, { onDelete: "cascade" }),
  responsibleUserId: varchar("responsible_user_id", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
  quality: integer("quality").notNull(),
  timing: integer("timing").notNull(),
  attention: integer("attention").notNull(),
  communication: integer("communication").notNull(),
  overall: integer("overall").notNull(),
  comment: text("comment"),
  answeredAt: timestamp("answered_at").notNull().defaultNow(),
}, (t) => [index("project_survey_org_contact_idx").on(t.organizationId, t.contactId)]);

/** Liga del avance que se manda al cliente (migración 0187). Cambiar `version` deja sin efecto las ligas anteriores. */
export const projectShare = pgTable("project_share", {
  projectId: varchar("project_id", { length: 255 }).primaryKey().references(() => project.id, { onDelete: "cascade" }),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  active: boolean("active").notNull().default(true),
  version: integer("version").notNull().default(1),
  /** Sin uso desde 2026-12-28: las tareas salen siempre, dentro de su etapa. */
  showTasks: boolean("show_tasks").notNull().default(false),
  createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** Notas y dudas que el cliente deja en la liga del avance. */
export const projectClientNote = pgTable("project_client_note", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  projectId: varchar("project_id", { length: 255 }).notNull().references(() => project.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 120 }).notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  index("project_client_note_project_idx").on(t.projectId, t.createdAt.desc()),
  index("project_client_note_org_idx").on(t.organizationId, t.createdAt),
]);

/** Consumo de IA por día (migración 0171). */
export const aiUsage = pgTable("ai_usage", {
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  source: varchar("source", { length: 20 }).notNull(),
  model: varchar("model", { length: 120 }).notNull(),
  calls: integer("calls").notNull().default(0),
  failures: integer("failures").notNull().default(0),
  inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
  outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
  elapsedMs: bigint("elapsed_ms", { mode: "number" }).notNull().default(0),
}, (t) => [primaryKey({ columns: [t.organizationId, t.day, t.source, t.model] })]);

/** Clave con la que el CRM firma sus avisos ante Apple y Google. Una por instancia (migración 0176). */
export const pushKey = pgTable("push_key", {
  id: varchar("id", { length: 16 }).primaryKey(),
  publicKey: varchar("public_key", { length: 120 }).notNull(),
  privateCipher: text("private_cipher").notNull(),
  privateIv: varchar("private_iv", { length: 64 }).notNull(),
  privateTag: varchar("private_tag", { length: 64 }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Navegador donde una persona recibe avisos. La dirección va cifrada: quien la tenga puede escribirle. */
export const pushDevice = pgTable("push_device", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  userId: varchar("user_id", { length: 255 }).notNull().references(() => user.id, { onDelete: "cascade" }),
  endpointHash: varchar("endpoint_hash", { length: 64 }).notNull(),
  subscriptionCipher: text("subscription_cipher").notNull(),
  subscriptionIv: varchar("subscription_iv", { length: 64 }).notNull(),
  subscriptionTag: varchar("subscription_tag", { length: 64 }).notNull(),
  kind: varchar("kind", { length: 16 }).$type<"movil" | "escritorio">().notNull(),
  browser: varchar("browser", { length: 40 }).notNull(),
  system: varchar("system", { length: 40 }).notNull(),
  status: varchar("status", { length: 12 }).$type<"activa" | "vencida">().notNull().default("activa"),
  lastNotificationId: varchar("last_notification_id", { length: 255 }),
  lastAcceptedAt: timestamp("last_accepted_at"),
  lastError: varchar("last_error", { length: 300 }),
  lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("push_device_org_endpoint_uq").on(t.organizationId, t.endpointHash),
  index("push_device_user_idx").on(t.organizationId, t.userId),
  check("push_device_status_check", sql`${t.status} in ('activa', 'vencida')`),
]);
/** Calificación diaria de cada cliente (migración 0173). */
export const contactHealth = pgTable("contact_health", {
  contactId: varchar("contact_id", { length: 255 }).notNull().references(() => contact.id, { onDelete: "cascade" }),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  score: integer("score").notNull(),
}, (t) => [primaryKey({ columns: [t.contactId, t.day] }), index("contact_health_org_day_idx").on(t.organizationId, t.day.desc())]);

/** Huella de los correos eliminados: sin asunto, remitente ni texto (migración 0174). */
export const emailDeleted = pgTable("email_deleted", {
  accountId: varchar("account_id", { length: 255 }).notNull().references(() => emailAccount.id, { onDelete: "cascade" }),
  messageHash: varchar("message_hash", { length: 64 }).notNull(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  deletedAt: timestamp("deleted_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.accountId, t.messageHash] })]);

/** Cuenta de Google autorizada por un negocio (migración 0175). Las claves van selladas con su negocio y su fila. */
export const googleConnection = pgTable("google_connection", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  googleSub: varchar("google_sub", { length: 255 }).notNull(),
  email: varchar("email", { length: 320 }).notNull(),
  clientId: varchar("client_id", { length: 255 }).notNull(),
  scopes: text("scopes").notNull(),
  refreshToken: text("refresh_token").notNull(),
  accessToken: text("access_token"),
  accessExpiresAt: timestamp("access_expires_at"),
  status: varchar("status", { length: 16 }).$type<"connected" | "needs_reauth" | "revoked" | "error">().notNull().default("connected"),
  lastError: varchar("last_error", { length: 40 }),
  createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("google_connection_org_sub_uq").on(t.organizationId, t.googleSub),
  check("google_connection_status_check", sql`${t.status} in ('connected', 'needs_reauth', 'revoked', 'error')`),
]);

/** Qué cuenta y qué propiedad usa cada servicio de Google en un negocio. */
export const googleServiceLink = pgTable("google_service_link", {
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  service: varchar("service", { length: 40 }).notNull(),
  connectionId: varchar("connection_id", { length: 255 }).notNull().references(() => googleConnection.id, { onDelete: "cascade" }),
  resourceId: varchar("resource_id", { length: 500 }),
  resourceName: varchar("resource_name", { length: 500 }),
  lastSyncAt: timestamp("last_sync_at"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.organizationId, t.service] })]);

/** Venta o prospecto calificado que se le devuelve a Google Ads (migración 0201). Uno por oportunidad y tipo. */
export const googleConversion = pgTable("google_conversion", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  /** Llave compuesta con el negocio, solo en SQL. */
  leadId: varchar("lead_id", { length: 255 }).notNull(),
  /** Tarjeta de Google que lo manda: `ads-ventas` o `ads-calificados`. */
  service: varchar("service", { length: 40 }).notNull(),
  clickId: varchar("click_id", { length: 255 }).notNull(),
  clickIdType: varchar("click_id_type", { length: 20 }).notNull(),
  /** pending | sent (Google lo recibió) | accepted (lo contó) | failed | skipped (dejó de ser cierto antes de enviarse) */
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextRunAt: timestamp("next_run_at"),
  requestId: varchar("request_id", { length: 255 }),
  error: text("error"),
  valueCents: bigint("value_cents", { mode: "number" }),
  currency: varchar("currency", { length: 10 }),
  occurredAt: timestamp("occurred_at").notNull(),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("google_conversion_lead_service_uq").on(t.organizationId, t.leadId, t.service),
  index("google_conversion_due_idx").on(t.nextRunAt).where(sql`${t.nextRunAt} IS NOT NULL`),
  index("google_conversion_org_created_idx").on(t.organizationId, t.service, t.createdAt),
]);

/** Propiedad que alguien de fuera mandó desde la landing. Su ficha nace en borrador (migración 0177). */
export const propertySubmission = pgTable(
  "property_submission",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Al borrar la ficha se van también los datos de contacto de quien la mandó. */
    productId: varchar("product_id", { length: 255 }).references(() => catalogProduct.id, { onDelete: "cascade" }),
    /** Lo genera el formulario: reenviar lo mismo no la duplica. */
    requestId: varchar("request_id", { length: 64 }).notNull(),
    status: varchar("status", { length: 16 }).$type<"pendiente" | "aprobada">().notNull().default("pendiente"),
    /** Datos de contacto de quien la mandó: solo los ve administración. */
    senderName: varchar("sender_name", { length: 120 }),
    senderPhone: varchar("sender_phone", { length: 32 }),
    senderEmail: varchar("sender_email", { length: 160 }),
    reviewedBy: varchar("reviewed_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("property_submission_request_uq").on(t.organizationId, t.requestId),
    index("property_submission_org_status_idx").on(t.organizationId, t.status, t.createdAt),
  ]
);

/** Personas que piden ser asesores desde la página pública. No crea cuentas: las abre administración. */
export const advisorApplication = pgTable(
  "advisor_application",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    /** Lo genera el formulario: reenviar lo mismo no la duplica. */
    requestId: varchar("request_id", { length: 64 }).notNull(),
    status: varchar("status", { length: 16 }).$type<"pendiente" | "aceptada" | "descartada">().notNull().default("pendiente"),
    name: varchar("name", { length: 120 }).notNull(),
    phone: varchar("phone", { length: 32 }).notNull(),
    email: varchar("email", { length: 160 }).notNull(),
    zone: varchar("zone", { length: 120 }),
    experience: varchar("experience", { length: 40 }),
    message: varchar("message", { length: 1000 }),
    reviewedBy: varchar("reviewed_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("advisor_application_request_uq").on(t.organizationId, t.requestId),
    index("advisor_application_org_status_idx").on(t.organizationId, t.status, t.createdAt),
    check("advisor_application_status_check", sql`${t.status} in ('pendiente', 'aceptada', 'descartada')`),
  ]
);

/**
 * Panel SaaS (migración 0178). Son datos de quien opera la instancia, no de un
 * negocio: `saas_plan` no lleva `organization_id` y solo se lee desde
 * `src/server/saas/`.
 */
export const saasPlan = pgTable("saas_plan", {
  id: varchar("id", { length: 255 }).primaryKey(),
  name: varchar("name", { length: 80 }).notNull(),
  description: varchar("description", { length: 300 }),
  priceCents: bigint("price_cents", { mode: "number" }).notNull().default(0),
  currency: varchar("currency", { length: 3 }).notNull().default("MXN"),
  period: varchar("period", { length: 8 }).$type<"mes" | "anio">().notNull().default("mes"),
  trialDays: integer("trial_days").notNull().default(0),
  /** Sin valor = sin límite. */
  maxUsers: integer("max_users"),
  maxContacts: integer("max_contacts"),
  maxProperties: integer("max_properties"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const saasSubscription = pgTable(
  "saas_subscription",
  {
    organizationId: varchar("organization_id", { length: 255 }).primaryKey().references(() => organization.id, { onDelete: "cascade" }),
    planId: varchar("plan_id", { length: 255 }).notNull().references(() => saasPlan.id, { onDelete: "restrict" }),
    status: varchar("status", { length: 16 }).$type<"prueba" | "activo" | "suspendido">().notNull().default("activo"),
    /** Lo acordado con este cliente: cambiar el precio del plan no lo mueve. */
    priceCents: bigint("price_cents", { mode: "number" }).notNull().default(0),
    currency: varchar("currency", { length: 3 }).notNull().default("MXN"),
    period: varchar("period", { length: 8 }).$type<"mes" | "anio">().notNull().default("mes"),
    trialEndsOn: date("trial_ends_on", { mode: "string" }),
    paidUntil: date("paid_until", { mode: "string" }),
    suspendedAt: timestamp("suspended_at"),
    /** Solo las lee quien opera la instancia. */
    notes: varchar("notes", { length: 1000 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("saas_subscription_status_idx").on(t.status), index("saas_subscription_plan_idx").on(t.planId)]
);

export const saasPayment = pgTable(
  "saas_payment",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    /** Al borrar el negocio el pago se queda: ese dinero sí entró. */
    organizationId: varchar("organization_id", { length: 255 }).references(() => organization.id, { onDelete: "set null" }),
    organizationName: varchar("organization_name", { length: 255 }).notNull(),
    planName: varchar("plan_name", { length: 80 }).notNull(),
    /** Lo genera el formulario: tocar dos veces no cobra dos veces. */
    requestId: varchar("request_id", { length: 64 }).notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    method: varchar("method", { length: 20 }).notNull(),
    paidOn: date("paid_on", { mode: "string" }).notNull(),
    coversUntil: date("covers_until", { mode: "string" }).notNull(),
    /** Cómo estaba antes, para poder anularlo. */
    previousStatus: varchar("previous_status", { length: 16 }).$type<"prueba" | "activo" | "suspendido">().notNull(),
    previousPaidUntil: date("previous_paid_until", { mode: "string" }),
    notes: varchar("notes", { length: 300 }),
    recordedBy: varchar("recorded_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    voidedAt: timestamp("voided_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("saas_payment_request_uq").on(t.requestId), index("saas_payment_org_idx").on(t.organizationId, t.createdAt)]
);

/** Enlace del catálogo web de cada persona del equipo, y el WhatsApp que abre. */
export const landingAdvisor = pgTable(
  "landing_advisor",
  {
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 }).notNull().references(() => user.id, { onDelete: "cascade" }),
    /** Va en el enlace en lugar del id de la persona. */
    code: varchar("code", { length: 16 }).notNull(),
    whatsapp: varchar("whatsapp", { length: 20 }).notNull().default(""),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.userId] }), uniqueIndex("landing_advisor_code_uq").on(t.organizationId, t.code)]
);

/** Visitas del catálogo web sumadas por día. No guarda visitas sueltas ni nada de quien visita. */
export const landingStat = pgTable(
  "landing_stat",
  {
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    /** Vacío: el enlace general. */
    advisorId: varchar("advisor_id", { length: 255 }).notNull().default(""),
    /** Vacío: el listado. */
    productId: varchar("product_id", { length: 255 }).notNull().default(""),
    views: integer("views").notNull().default(0),
    visitors: integer("visitors").notNull().default(0),
    whatsappClicks: integer("whatsapp_clicks").notNull().default(0),
    readSeconds: integer("read_seconds").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.day, t.advisorId, t.productId] })]
);

/**
 * Recordatorios (migración 0186). El plan se guarda en hora de pared del negocio
 * (`starts_on`, `at_time`); `next_at` y `pending_at` son instantes calculados.
 */
export const reminder = pgTable("reminder", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 160 }).notNull(),
  notes: text("notes"),
  /** A quién se le avisa. */
  assignedUserId: varchar("assigned_user_id", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
  createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
  repeat: varchar("repeat", { length: 10 }).$type<ReminderRepeat>().notNull(),
  every: integer("every").notNull().default(1),
  startsOn: date("starts_on").notNull(),
  atTime: varchar("at_time", { length: 5 }).notNull(),
  /** Solo por horas: última hora del día en que puede avisar. */
  untilTime: varchar("until_time", { length: 5 }),
  active: boolean("active").notNull().default(true),
  /** Siguiente aviso; `null` = ya no habrá más o está en pausa. */
  nextAt: timestamp("next_at"),
  /** Ya avisó y nadie lo ha marcado como hecho. */
  pendingAt: timestamp("pending_at"),
  lastDoneAt: timestamp("last_done_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  index("reminder_org_user_idx").on(t.organizationId, t.assignedUserId),
  index("reminder_due_idx").on(t.nextAt).where(sql`${t.active} = true and ${t.nextAt} is not null`),
  check("reminder_repeat_check", sql`${t.repeat} in ('once', 'hours', 'days', 'weeks', 'months')`),
  check("reminder_every_check", sql`${t.every} > 0`),
]);

/**
 * Publicaciones en Facebook e Instagram (migración 0190). Cada canal lleva su
 * estado: uno puede salir y el otro fallar. `*_try_at` es cuándo le toca al
 * barrido; en `sending`, hasta cuándo se le espera a quien la tomó.
 */
export const socialPost = pgTable("social_post", {
  id: varchar("id", { length: 255 }).primaryKey(),
  organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
  createdBy: varchar("created_by", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
  requestKey: varchar("request_key", { length: 64 }).notNull(),
  productId: varchar("product_id", { length: 255 }).references(() => catalogProduct.id, { onDelete: "set null" }),
  body: text("body").notNull().default(""),
  /** Texto propio para Instagram; vacío = el mismo. */
  instagramBody: text("instagram_body"),
  link: text("link"),
  /** Archivos propios en `MEDIA_DIR/{negocio}/social`. */
  photos: jsonb("photos").$type<string[]>().notNull().default([]),
  /** Publicación del muro, reel o historia. */
  kind: varchar("kind", { length: 10 }).$type<SocialKind>().notNull().default("post"),
  /** Va en lugar de las fotos. */
  video: varchar("video", { length: 80 }),
  scheduledAt: timestamp("scheduled_at"),
  facebookStatus: varchar("facebook_status", { length: 10 }).$type<ChannelStatus>().notNull().default("off"),
  facebookPostId: varchar("facebook_post_id", { length: 255 }),
  facebookUrl: text("facebook_url"),
  facebookError: text("facebook_error"),
  facebookAttempts: integer("facebook_attempts").notNull().default(0),
  facebookTryAt: timestamp("facebook_try_at"),
  instagramStatus: varchar("instagram_status", { length: 10 }).$type<ChannelStatus>().notNull().default("off"),
  /** Lo preparado en Instagram: dice si alcanzó a publicarse cuando la red falla. */
  instagramContainerId: varchar("instagram_container_id", { length: 255 }),
  instagramPostId: varchar("instagram_post_id", { length: 255 }),
  instagramUrl: text("instagram_url"),
  instagramError: text("instagram_error"),
  instagramAttempts: integer("instagram_attempts").notNull().default(0),
  instagramTryAt: timestamp("instagram_try_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("social_post_request_uq").on(t.organizationId, t.requestKey),
  index("social_post_org_idx").on(t.organizationId, t.createdAt),
  index("social_post_facebook_due_idx").on(t.facebookTryAt).where(sql`${t.facebookTryAt} is not null`),
  index("social_post_instagram_due_idx").on(t.instagramTryAt).where(sql`${t.instagramTryAt} is not null`),
  check("social_post_kind_check", sql`${t.kind} in ('post', 'reel', 'story')`),
  check("social_post_facebook_status_check", sql`${t.facebookStatus} in ('off', 'draft', 'waiting', 'sending', 'scheduled', 'published', 'failed')`),
  check("social_post_instagram_status_check", sql`${t.instagramStatus} in ('off', 'draft', 'waiting', 'sending', 'published', 'failed')`),
]);

/** Enlace corto y público del catálogo (`dominio/nombre`): el de un negocio, el de una persona o el de una ficha. */
export const shortLink = pgTable(
  "short_link",
  {
    slug: varchar("slug", { length: 80 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 10 }).$type<"catalogo" | "ficha">().notNull(),
    /** Persona o producto; vacío es el catálogo general. */
    targetId: varchar("target_id", { length: 255 }).notNull().default(""),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("short_link_target_uq").on(t.organizationId, t.kind, t.targetId),
    check("short_link_kind_check", sql`${t.kind} in ('catalogo', 'ficha')`),
  ]
);

/**
 * Registro de archivos (migración 0195). Una fila por original en `MEDIA_DIR`;
 * la fuente de verdad sigue siendo el disco y la tabla de cada módulo.
 */
export const storedFile = pgTable(
  "stored_file",
  {
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    /** Relativa a la carpeta del negocio. */
    storagePath: varchar("storage_path", { length: 512 }).notNull(),
    category: varchar("category", { length: 24 }).notNull(),
    sha256: varchar("sha256", { length: 64 }),
    mimeType: varchar("mime_type", { length: 255 }),
    bytes: bigint("bytes", { mode: "number" }).notNull(),
    derivedBytes: bigint("derived_bytes", { mode: "number" }).notNull().default(0),
    width: integer("width"),
    height: integer("height"),
    ownerId: varchar("owner_id", { length: 255 }).references(() => user.id, { onDelete: "set null" }),
    /** Falso: ningún registro del CRM apunta ya a este archivo. Solo informa; nada lo borra. */
    referenced: boolean("referenced").notNull().default(true),
    status: varchar("status", { length: 10 }).$type<"listo" | "error">().notNull().default("listo"),
    /** Dos rutas con el mismo inodo ya comparten espacio en disco. */
    inode: varchar("inode", { length: 40 }),
    modifiedAt: timestamp("modified_at").notNull(),
    uploadedAt: timestamp("uploaded_at").notNull(),
    indexedAt: timestamp("indexed_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "stored_file_pk", columns: [t.organizationId, t.storagePath] }),
    index("stored_file_org_hash_idx").on(t.organizationId, t.sha256),
    check("stored_file_status_check", sql`${t.status} in ('listo', 'error')`),
  ]
);

/** Archivos entregados por día: cuentas, nunca quién los pidió. */
export const fileTransferDaily = pgTable(
  "file_transfer_daily",
  {
    organizationId: varchar("organization_id", { length: 255 }).notNull().references(() => organization.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    kind: varchar("kind", { length: 12 }).$type<"original" | "vista" | "miniatura" | "error">().notNull(),
    requests: integer("requests").notNull().default(0),
    bytes: bigint("bytes", { mode: "number" }).notNull().default(0),
  },
  (t) => [
    primaryKey({ name: "file_transfer_daily_pk", columns: [t.organizationId, t.day, t.kind] }),
    check("file_transfer_daily_kind_check", sql`${t.kind} in ('original', 'vista', 'miniatura', 'error')`),
  ]
);
