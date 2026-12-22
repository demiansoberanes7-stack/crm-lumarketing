import { eq, sql } from "drizzle-orm";
import type { AgentFichaField, AgentRules } from "@/lib/agent-config";
import type {
  ProjectStepDefinition,
  ProjectTemplateStep,
  ProjectTemplateTask,
} from "@/lib/project-templates";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/* ============================================================
 * Auth (Better Auth + plugin organization)
 * ============================================================ */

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

/** Trazabilidad de cada acción MCP no-leída (escritura/borrado/envío/admin). */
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
  // 0109 — La suspensión pertenece a la membresía, no al usuario global: una
  // cuenta puede pertenecer a varias organizaciones sin quedar bloqueada en todas.
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  suspendedByUserId: varchar("suspended_by_user_id", { length: 255 })
    .references(() => user.id, { onDelete: "set null" }),
  suspensionReason: text("suspension_reason"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** 0108 — Sobrescrituras de la matriz RBAC por organización y rol. */
export const organizationRolePermission = pgTable(
  "organization_role_permission",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 30 }).notNull(),
    module: varchar("module", { length: 40 }).notNull(),
    canView: boolean("can_view").notNull().default(false),
    canCreate: boolean("can_create").notNull().default(false),
    canEdit: boolean("can_edit").notNull().default(false),
    canDelete: boolean("can_delete").notNull().default(false),
    canAssign: boolean("can_assign").notNull().default(false),
    updatedByUserId: varchar("updated_by_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("organization_role_permission_org_role_module_uq").on(
      t.organizationId,
      t.role,
      t.module,
    ),
    index("organization_role_permission_org_idx").on(t.organizationId),
    check(
      "organization_role_permission_role_check",
      sql`${t.role} in ('administrador', 'asesor')`,
    ),
    check(
      "organization_role_permission_module_check",
      sql`${t.module} in (
        'dashboard', 'propiedades', 'prospectos', 'agenda', 'rentas',
        'expedientes', 'mensajeria', 'reportes', 'roles', 'configuracion'
      )`,
    ),
    check(
      "organization_role_permission_actions_require_view_check",
      sql`${t.canView} or not (${t.canCreate} or ${t.canEdit} or ${t.canDelete} or ${t.canAssign})`,
    ),
  ],
);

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
});

/* ============================================================
 * Dominio (toda tabla lleva organization_id NOT NULL + índice org-first)
 * ============================================================ */

/** Inmueble físico. Precio, operación y estado comercial viven en publicación. */
export const property = pgTable(
  "property",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 50 }).notNull(),
    type: varchar("type", { length: 30 }).notNull(),
    address: varchar("address", { length: 500 }).notNull(),
    city: varchar("city", { length: 120 }).notNull(),
    neighborhood: varchar("neighborhood", { length: 120 }).notNull(),
    areaM2: numeric("area_m2", { precision: 12, scale: 2 }).$type<number>(),
    bedrooms: integer("bedrooms"),
    bathrooms: numeric("bathrooms", { precision: 4, scale: 1 }).$type<number>(),
    parking: integer("parking"),
    description: text("description"),
    latitude: numeric("latitude", { precision: 10, scale: 7 }).$type<number>(),
    longitude: numeric("longitude", { precision: 10, scale: 7 }).$type<number>(),
    archivedAt: timestamp("archived_at"),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("property_org_code_uq").on(t.organizationId, t.code),
    uniqueIndex("property_org_id_uq").on(t.organizationId, t.id),
    index("property_org_city_neighborhood_idx").on(
      t.organizationId,
      t.city,
      t.neighborhood
    ),
    index("property_org_type_idx").on(t.organizationId, t.type),
    check("property_type_check", sql`${t.type} in ('casa', 'departamento', 'terreno', 'local', 'otro')`),
    check("property_area_check", sql`${t.areaM2} is null or ${t.areaM2} > 0`),
    check("property_bedrooms_check", sql`${t.bedrooms} is null or ${t.bedrooms} >= 0`),
    check("property_bathrooms_check", sql`${t.bathrooms} is null or ${t.bathrooms} >= 0`),
    check("property_parking_check", sql`${t.parking} is null or ${t.parking} >= 0`),
    check(
      "property_coordinates_check",
      sql`(${t.latitude} is null and ${t.longitude} is null) or (${t.latitude} between -90 and 90 and ${t.longitude} between -180 and 180)`
    ),
  ]
);

/** Oferta de venta/renta: puede coexistir una abierta de cada operación. */
export const propertyListing = pgTable(
  "property_listing",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    propertyId: varchar("property_id", { length: 255 }).notNull(),
    operation: varchar("operation", { length: 10 }).notNull(),
    priceCents: bigint("price_cents", { mode: "number" }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("borrador"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [property.organizationId, property.id],
      name: "property_listing_org_property_fk",
    }).onDelete("cascade"),
    uniqueIndex("property_listing_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("property_listing_org_property_open_operation_uq")
      .on(t.organizationId, t.propertyId, t.operation)
      .where(sql`${t.status} in ('borrador', 'activa', 'apartada')`),
    index("property_listing_org_status_operation_idx").on(
      t.organizationId,
      t.status,
      t.operation
    ),
    check("property_listing_operation_check", sql`${t.operation} in ('venta', 'renta')`),
    check(
      "property_listing_status_check",
      sql`${t.status} in ('borrador', 'activa', 'apartada', 'vendida', 'rentada', 'retirada')`
    ),
    check("property_listing_price_check", sql`${t.priceCents} >= 0`),
    check("property_listing_currency_check", sql`${t.currency} in ('MXN', 'USD')`),
    check(
      "property_listing_terminal_operation_check",
      sql`(${t.status} <> 'vendida' or ${t.operation} = 'venta') and (${t.status} <> 'rentada' or ${t.operation} = 'renta')`
    ),
  ]
);

/** Historial append-only de estado de cada publicación. */
export const propertyListingEvent = pgTable(
  "property_listing_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    propertyListingId: varchar("property_listing_id", { length: 255 }).notNull(),
    fromStatus: varchar("from_status", { length: 20 }),
    toStatus: varchar("to_status", { length: 20 }).notNull(),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    reason: varchar("reason", { length: 500 }),
    occurredAt: timestamp("occurred_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.propertyListingId],
      foreignColumns: [propertyListing.organizationId, propertyListing.id],
      name: "property_listing_event_org_listing_fk",
    }).onDelete("cascade"),
    index("property_listing_event_org_listing_time_idx").on(
      t.organizationId,
      t.propertyListingId,
      t.occurredAt
    ),
    check(
      "property_listing_event_from_status_check",
      sql`${t.fromStatus} is null or ${t.fromStatus} in ('borrador', 'activa', 'apartada', 'vendida', 'rentada', 'retirada')`
    ),
    check(
      "property_listing_event_to_status_check",
      sql`${t.toStatus} in ('borrador', 'activa', 'apartada', 'vendida', 'rentada', 'retirada')`
    ),
  ]
);

/** Historial de asesores asignados; cerrar una fila preserva la trazabilidad. */
export const propertyAssignment = pgTable(
  "property_assignment",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    propertyId: varchar("property_id", { length: 255 }).notNull(),
    assignedUserId: varchar("assigned_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    assignedUserName: varchar("assigned_user_name", { length: 255 }).notNull(),
    assignedByUserId: varchar("assigned_by_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    assignedAt: timestamp("assigned_at").notNull().defaultNow(),
    endedAt: timestamp("ended_at"),
    endedByUserId: varchar("ended_by_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    endReason: varchar("end_reason", { length: 500 }),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [property.organizationId, property.id],
      name: "property_assignment_org_property_fk",
    }).onDelete("cascade"),
    index("property_assignment_org_property_time_idx").on(
      t.organizationId,
      t.propertyId,
      t.assignedAt
    ),
    index("property_assignment_org_user_end_idx").on(
      t.organizationId,
      t.assignedUserId,
      t.endedAt
    ),
    uniqueIndex("property_assignment_active_user_uq")
      .on(t.organizationId, t.propertyId, t.assignedUserId)
      .where(sql`${t.endedAt} is null and ${t.assignedUserId} is not null`),
    check("property_assignment_end_check", sql`${t.endedAt} is null or ${t.endedAt} >= ${t.assignedAt}`),
  ]
);

/** Imagen inmobiliaria privada. Nunca se sirve desde la ruta pública del catálogo. */
export const propertyPhoto = pgTable(
  "property_photo",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    propertyId: varchar("property_id", { length: 255 }).notNull(),
    storagePath: varchar("storage_path", { length: 512 }).notNull(),
    mimeType: varchar("mime_type", { length: 50 }).notNull(),
    bytes: integer("bytes").notNull(),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    width: integer("width"),
    height: integer("height"),
    altText: varchar("alt_text", { length: 255 }),
    position: integer("position").notNull().default(0),
    isPrimary: boolean("is_primary").notNull().default(false),
    uploadedBy: varchar("uploaded_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [property.organizationId, property.id],
      name: "property_photo_org_property_fk",
    }).onDelete("cascade"),
    index("property_photo_org_property_position_idx").on(
      t.organizationId,
      t.propertyId,
      t.position
    ),
    uniqueIndex("property_photo_one_primary_uq")
      .on(t.organizationId, t.propertyId)
      .where(sql`${t.isPrimary} = true`),
    check("property_photo_mime_check", sql`${t.mimeType} in ('image/jpeg', 'image/png')`),
    check("property_photo_bytes_check", sql`${t.bytes} > 0 and ${t.bytes} <= 10485760`),
    check("property_photo_position_check", sql`${t.position} >= 0`),
  ]
);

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
    email: varchar("email", { length: 255 }),
    waUserId: varchar("wa_user_id", { length: 255 }),
    name: varchar("name", { length: 255 }).notNull(),
    nameSource: varchar("name_source", { length: 20 })
      .notNull()
      .default("perfil"),
    notes: text("notes"),
    ficha: jsonb("ficha"),
    source: varchar("source", { length: 20 }),
    /** Producto comprado, solo cuando `source = 'compra'`. */
    purchaseProduct: varchar("purchase_product", { length: 255 }),
    /** Fecha de la compra, solo cuando `source = 'compra'`. */
    purchaseDate: timestamp("purchase_date"),
    /** Monto de la compra en centavos (el del lead es el del trato en curso). */
    purchaseAmountCents: integer("purchase_amount_cents"),
    /** Cómo se contactó: red social, llamada, correo o presencial (lib/contact-medium). */
    medium: varchar("medium", { length: 30 }),
    /** La red social elegida, solo cuando `medium = 'red_social'`. */
    mediumDetail: varchar("medium_detail", { length: 60 }),
    /** Se fija al ganar una oportunidad y sobrevive a su archivo o eliminación. */
    customerSince: timestamp("customer_since"),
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
    archivedAt: timestamp("archived_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("contact_org_channel_identity_uq").on(
      t.organizationId,
      t.channel,
      t.waIdentity
    ),
    index("contact_org_wa_user_id_idx").on(t.organizationId, t.waUserId),
    index("contact_org_name_idx").on(t.organizationId, t.name),
    index("contact_org_customer_since_idx")
      .on(t.organizationId, t.customerSince)
      .where(sql`${t.customerSince} IS NOT NULL`),
    uniqueIndex("contact_org_id_uq").on(t.organizationId, t.id),
  ]
);

/** Identidad civil/comercial de titulares/cotitulares; RFC/CURP cifrados. */
export const parteInmobiliaria = pgTable(
  "parte_inmobiliaria",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: varchar("contact_id", { length: 255 }),
    kind: varchar("kind", { length: 20 }).notNull().default("fisica"),
    name: varchar("name", { length: 255 }).notNull(),
    normalizedName: varchar("normalized_name", { length: 255 }).notNull(),
    rfcCipher: text("rfc_cipher"),
    rfcIv: varchar("rfc_iv", { length: 64 }),
    rfcTag: varchar("rfc_tag", { length: 64 }),
    curpCipher: text("curp_cipher"),
    curpIv: varchar("curp_iv", { length: 64 }),
    curpTag: varchar("curp_tag", { length: 64 }),
    notes: text("notes"),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.contactId],
      foreignColumns: [contact.organizationId, contact.id],
      name: "parte_inmobiliaria_org_contact_fk",
    }).onDelete("set null"),
    uniqueIndex("parte_inmobiliaria_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("parte_inmobiliaria_org_contact_uq")
      .on(t.organizationId, t.contactId)
      .where(sql`${t.contactId} is not null`),
    index("parte_inmobiliaria_org_normalized_name_idx").on(
      t.organizationId,
      t.normalizedName
    ),
    check("parte_inmobiliaria_kind_check", sql`${t.kind} in ('fisica', 'moral')`),
    check(
      "parte_inmobiliaria_rfc_check",
      sql`(${t.rfcCipher} is null and ${t.rfcIv} is null and ${t.rfcTag} is null) or (${t.rfcCipher} is not null and ${t.rfcIv} is not null and ${t.rfcTag} is not null)`
    ),
    check(
      "parte_inmobiliaria_curp_check",
      sql`(${t.curpCipher} is null and ${t.curpIv} is null and ${t.curpTag} is null) or (${t.curpCipher} is not null and ${t.curpIv} is not null and ${t.curpTag} is not null)`
    ),
  ]
);

/** Relación N:M propiedad–titular/cotitular con participación y vigencia opcionales. */
export const propiedadTitular = pgTable(
  "propiedad_titular",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    propertyId: varchar("property_id", { length: 255 }).notNull(),
    parteId: varchar("parte_id", { length: 255 }).notNull(),
    ownershipPercent: numeric("ownership_percent", { precision: 5, scale: 2 }).$type<number>(),
    validFrom: timestamp("valid_from"),
    validTo: timestamp("valid_to"),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [property.organizationId, property.id],
      name: "propiedad_titular_org_property_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.organizationId, t.parteId],
      foreignColumns: [parteInmobiliaria.organizationId, parteInmobiliaria.id],
      name: "propiedad_titular_org_parte_fk",
    }).onDelete("cascade"),
    uniqueIndex("propiedad_titular_org_property_parte_uq").on(
      t.organizationId,
      t.propertyId,
      t.parteId
    ),
    index("propiedad_titular_org_property_valid_idx").on(
      t.organizationId,
      t.propertyId,
      t.validFrom
    ),
    index("propiedad_titular_org_parte_valid_idx").on(
      t.organizationId,
      t.parteId,
      t.validFrom
    ),
    check(
      "propiedad_titular_percent_check",
      sql`${t.ownershipPercent} is null or (${t.ownershipPercent} >= 0 and ${t.ownershipPercent} <= 100)`
    ),
    check(
      "propiedad_titular_validity_check",
      sql`${t.validTo} is null or ${t.validFrom} is null or ${t.validTo} >= ${t.validFrom}`
    ),
  ]
);

/** Bitácora append-only de accesos a datos fiscales sensibles. */
export const accesoBitacora = pgTable(
  "acceso_bitacora",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    resourceType: varchar("resource_type", { length: 50 }).notNull(),
    resourceId: varchar("resource_id", { length: 255 }).notNull(),
    action: varchar("action", { length: 50 }).notNull(),
    result: varchar("result", { length: 20 }).notNull().default("permitido"),
    reason: varchar("reason", { length: 500 }),
    occurredAt: timestamp("occurred_at").notNull().defaultNow(),
  },
  (t) => [
    index("acceso_bitacora_org_resource_time_idx").on(
      t.organizationId,
      t.resourceType,
      t.resourceId,
      t.occurredAt
    ),
    index("acceso_bitacora_org_actor_time_idx").on(
      t.organizationId,
      t.actorUserId,
      t.occurredAt
    ),
    check("acceso_bitacora_result_check", sql`${t.result} in ('permitido', 'denegado')`),
  ]
);

/** 0102 — Etiquetas de propiedades (comerciales o internas; internas se excluyen del PDF). */
export const propertyTag = pgTable(
  "property_tag",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    kind: varchar("kind", { length: 20 }).notNull().default("comercial"),
    color: varchar("color", { length: 30 }).notNull().default("slate"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("property_tag_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("property_tag_org_name_uq").on(t.organizationId, t.name),
    check("property_tag_kind_check", sql`${t.kind} in ('comercial', 'interna')`),
  ]
);

export const propertyTagAssignment = pgTable(
  "property_tag_assignment",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    propertyId: varchar("property_id", { length: 255 }).notNull(),
    tagId: varchar("tag_id", { length: 255 }).notNull(),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "property_tag_assignment_org_property_fk",
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [property.organizationId, property.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "property_tag_assignment_org_tag_fk",
      columns: [t.organizationId, t.tagId],
      foreignColumns: [propertyTag.organizationId, propertyTag.id],
    }).onDelete("cascade"),
    uniqueIndex("property_tag_assignment_org_prop_tag_uq").on(
      t.organizationId,
      t.propertyId,
      t.tagId
    ),
  ]
);

/** 0102 — Contratos de arrendamiento y cobranza mensual con prorrateo e idempotencia. */
export const rentalContract = pgTable(
  "rental_contract",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    propertyId: varchar("property_id", { length: 255 }).notNull(),
    listingId: varchar("listing_id", { length: 255 }),
    tenantContactId: varchar("tenant_contact_id", { length: 255 }),
    tenantName: varchar("tenant_name", { length: 255 }).notNull(),
    tenantPhone: varchar("tenant_phone", { length: 50 }),
    tenantEmail: varchar("tenant_email", { length: 255 }),
    advisorUserId: varchar("advisor_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    monthlyRentCents: bigint("monthly_rent_cents", { mode: "number" }).notNull(),
    depositCents: bigint("deposit_cents", { mode: "number" }).notNull().default(0),
    currency: varchar("currency", { length: 3 }).notNull().default("MXN"),
    paymentDay: integer("payment_day").notNull().default(1),
    startDate: timestamp("start_date", { withTimezone: true }).notNull(),
    endDate: timestamp("end_date", { withTimezone: true }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("vigente"),
    notes: text("notes"),
    idempotencyKey: varchar("idempotency_key", { length: 200 }).notNull(),
    renewedFromContractId: varchar("renewed_from_contract_id", { length: 255 }),
    terminatedOn: timestamp("terminated_on", { withTimezone: true }),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("rental_contract_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("rental_contract_org_idempotency_uq").on(t.organizationId, t.idempotencyKey),
    index("rental_contract_org_status_idx").on(t.organizationId, t.status),
    index("rental_contract_org_property_dates_idx").on(
      t.organizationId,
      t.propertyId,
      t.startDate,
      t.endDate
    ),
    index("rental_contract_org_advisor_idx").on(t.organizationId, t.advisorUserId),
    check("rental_contract_rent_check", sql`${t.monthlyRentCents} >= 0`),
    check("rental_contract_deposit_check", sql`${t.depositCents} >= 0`),
    check("rental_contract_currency_check", sql`${t.currency} in ('MXN', 'USD')`),
    check("rental_contract_payment_day_check", sql`${t.paymentDay} between 1 and 31`),
    check("rental_contract_dates_check", sql`${t.endDate} >= ${t.startDate}`),
    check(
      "rental_contract_status_check",
      sql`${t.status} in ('borrador', 'vigente', 'por_vencer', 'vencido', 'renovado', 'terminado')`
    ),
    foreignKey({
      name: "rental_contract_org_property_fk",
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [property.organizationId, property.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "rental_contract_org_listing_fk",
      columns: [t.organizationId, t.listingId],
      foreignColumns: [propertyListing.organizationId, propertyListing.id],
    }).onDelete("set null"),
    foreignKey({
      name: "rental_contract_org_contact_fk",
      columns: [t.organizationId, t.tenantContactId],
      foreignColumns: [contact.organizationId, contact.id],
    }).onDelete("set null"),
  ]
);

export const rentalCharge = pgTable(
  "rental_charge",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contractId: varchar("contract_id", { length: 255 }).notNull(),
    periodKey: varchar("period_key", { length: 40 }).notNull(),
    kind: varchar("kind", { length: 20 }).notNull().default("mensual"),
    idempotencyKey: varchar("idempotency_key", { length: 255 }).notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("MXN"),
    dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("pendiente"),
    prorationDays: integer("proration_days"),
    prorationTotalDays: integer("proration_total_days"),
    baseMonthlyCents: bigint("base_monthly_cents", { mode: "number" }),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("rental_charge_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("rental_charge_org_contract_id_uq").on(t.organizationId, t.contractId, t.id),
    uniqueIndex("rental_charge_org_contract_idem_uq").on(
      t.organizationId,
      t.contractId,
      t.idempotencyKey
    ),
    index("rental_charge_org_status_due_idx").on(t.organizationId, t.status, t.dueDate),
    check("rental_charge_kind_check", sql`${t.kind} in ('mensual', 'ajuste', 'deposito')`),
    check(
      "rental_charge_amount_check",
      sql`(${t.kind} in ('mensual', 'deposito') and ${t.amountCents} > 0) or (${t.kind} = 'ajuste' and ${t.amountCents} <> 0)`
    ),
    check("rental_charge_currency_check", sql`${t.currency} in ('MXN', 'USD')`),
    check(
      "rental_charge_status_check",
      sql`${t.status} in ('pendiente', 'parcial', 'pagado', 'atrasado', 'credito', 'aplicado', 'cancelado', 'reembolsado')`
    ),
    foreignKey({
      name: "rental_charge_org_contract_fk",
      columns: [t.organizationId, t.contractId],
      foreignColumns: [rentalContract.organizationId, rentalContract.id],
    }).onDelete("cascade"),
  ]
);

export const rentalPayment = pgTable(
  "rental_payment",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    chargeId: varchar("charge_id", { length: 255 }).notNull(),
    contractId: varchar("contract_id", { length: 255 }).notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("MXN"),
    method: varchar("method", { length: 30 }).notNull().default("spei"),
    reference: varchar("reference", { length: 255 }),
    idempotencyKey: varchar("idempotency_key", { length: 200 }).notNull(),
    requestHash: varchar("request_hash", { length: 64 }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
    recordedBy: varchar("recorded_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("rental_payment_org_idempotency_uq").on(t.organizationId, t.idempotencyKey),
    index("rental_payment_org_contract_idx").on(t.organizationId, t.contractId),
    index("rental_payment_org_charge_idx").on(t.organizationId, t.chargeId),
    check("rental_payment_amount_check", sql`${t.amountCents} > 0`),
    check("rental_payment_currency_check", sql`${t.currency} in ('MXN', 'USD')`),
    foreignKey({
      name: "rental_payment_org_charge_fk",
      columns: [t.organizationId, t.chargeId],
      foreignColumns: [rentalCharge.organizationId, rentalCharge.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "rental_payment_org_contract_fk",
      columns: [t.organizationId, t.contractId],
      foreignColumns: [rentalContract.organizationId, rentalContract.id],
    }).onDelete("cascade"),
  ]
);

/** Bitácora append-only de cambios contractuales y movimientos financieros. */
export const rentalContractEvent = pgTable(
  "rental_contract_event",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    contractId: varchar("contract_id", { length: 255 }).notNull(),
    eventType: varchar("event_type", { length: 40 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 200 }).notNull(),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    effectiveDate: timestamp("effective_date", { withTimezone: true }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("rental_contract_event_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("rental_contract_event_org_contract_idem_uq").on(
      t.organizationId,
      t.contractId,
      t.idempotencyKey
    ),
    index("rental_contract_event_org_contract_time_idx").on(
      t.organizationId,
      t.contractId,
      t.createdAt
    ),
    foreignKey({
      name: "rental_contract_event_org_contract_fk",
      columns: [t.organizationId, t.contractId],
      foreignColumns: [rentalContract.organizationId, rentalContract.id],
    }).onDelete("cascade"),
  ]
);

/** Aplicación de un crédito (ajuste negativo o depósito) a un cargo positivo. */
export const rentalChargeApplication = pgTable(
  "rental_charge_application",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    contractId: varchar("contract_id", { length: 255 }).notNull(),
    sourceChargeId: varchar("source_charge_id", { length: 255 }).notNull(),
    targetChargeId: varchar("target_charge_id", { length: 255 }).notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 200 }).notNull(),
    appliedBy: varchar("applied_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("rental_charge_application_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("rental_charge_application_org_idem_uq").on(t.organizationId, t.idempotencyKey),
    check("rental_charge_application_amount_check", sql`${t.amountCents} > 0`),
    check("rental_charge_application_distinct_check", sql`${t.sourceChargeId} <> ${t.targetChargeId}`),
    check("rental_charge_application_currency_check", sql`${t.currency} in ('MXN', 'USD')`),
    foreignKey({
      name: "rental_charge_application_org_source_fk",
      columns: [t.organizationId, t.contractId, t.sourceChargeId],
      foreignColumns: [rentalCharge.organizationId, rentalCharge.contractId, rentalCharge.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "rental_charge_application_org_target_fk",
      columns: [t.organizationId, t.contractId, t.targetChargeId],
      foreignColumns: [rentalCharge.organizationId, rentalCharge.contractId, rentalCharge.id],
    }).onDelete("cascade"),
  ]
);

/** Salida de efectivo por devolución de depósito; no es un pago nuevo. */
export const rentalRefund = pgTable(
  "rental_refund",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    contractId: varchar("contract_id", { length: 255 }).notNull(),
    chargeId: varchar("charge_id", { length: 255 }).notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    method: varchar("method", { length: 30 }).notNull(),
    reference: varchar("reference", { length: 255 }),
    reason: varchar("reason", { length: 500 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 200 }).notNull(),
    refundedBy: varchar("refunded_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("rental_refund_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("rental_refund_org_idem_uq").on(t.organizationId, t.idempotencyKey),
    index("rental_refund_org_charge_idx").on(t.organizationId, t.chargeId),
    check("rental_refund_amount_check", sql`${t.amountCents} > 0`),
    check("rental_refund_currency_check", sql`${t.currency} in ('MXN', 'USD')`),
    foreignKey({
      name: "rental_refund_org_charge_fk",
      columns: [t.organizationId, t.contractId, t.chargeId],
      foreignColumns: [rentalCharge.organizationId, rentalCharge.contractId, rentalCharge.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "rental_refund_org_contract_fk",
      columns: [t.organizationId, t.contractId],
      foreignColumns: [rentalContract.organizationId, rentalContract.id],
    }).onDelete("cascade"),
  ]
);

/** 0102 — Expedientes privados y documentos con bitácora de lectura/descarga. */
export const expediente = pgTable(
  "expediente",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    scope: varchar("scope", { length: 20 }).notNull().default("propiedad"),
    title: varchar("title", { length: 255 }).notNull(),
    propertyId: varchar("property_id", { length: 255 }),
    contractId: varchar("contract_id", { length: 255 }),
    contactId: varchar("contact_id", { length: 255 }),
    advisorUserId: varchar("advisor_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    status: varchar("status", { length: 20 }).notNull().default("abierto"),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    idempotencyKey: varchar("idempotency_key", { length: 200 }),
    requestHash: varchar("request_hash", { length: 64 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("expediente_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("expediente_org_idempotency_uq")
      .on(t.organizationId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index("expediente_org_advisor_idx").on(t.organizationId, t.advisorUserId),
    check("expediente_scope_check", sql`${t.scope} in ('propiedad', 'cliente', 'contrato')`),
    check("expediente_status_check", sql`${t.status} in ('abierto', 'completo', 'cerrado')`),
    foreignKey({
      name: "expediente_org_property_fk",
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [property.organizationId, property.id],
    }).onDelete("set null"),
    foreignKey({
      name: "expediente_org_contract_fk",
      columns: [t.organizationId, t.contractId],
      foreignColumns: [rentalContract.organizationId, rentalContract.id],
    }).onDelete("set null"),
    foreignKey({
      name: "expediente_org_contact_fk",
      columns: [t.organizationId, t.contactId],
      foreignColumns: [contact.organizationId, contact.id],
    }).onDelete("set null"),
  ]
);

export const expedienteDocumento = pgTable(
  "expediente_documento",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    expedienteId: varchar("expediente_id", { length: 255 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    category: varchar("category", { length: 30 }).notNull().default("adicional"),
    status: varchar("status", { length: 20 }).notNull().default("pendiente"),
    storageKey: varchar("storage_key", { length: 500 }).notNull(),
    mimeType: varchar("mime_type", { length: 120 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    uploadedBy: varchar("uploaded_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    reviewedBy: varchar("reviewed_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at"),
    notes: text("notes"),
    idempotencyKey: varchar("idempotency_key", { length: 200 }),
    requestHash: varchar("request_hash", { length: 64 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("expediente_doc_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("expediente_doc_org_idempotency_uq")
      .on(t.organizationId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index("expediente_doc_org_exp_idx").on(t.organizationId, t.expedienteId),
    check(
      "expediente_doc_category_check",
      sql`${t.category} in ('contrato', 'identificacion', 'comprobante', 'escritura', 'adicional')`,
    ),
    check(
      "expediente_doc_status_check",
      sql`${t.status} in ('pendiente', 'en_revision', 'aprobado', 'rechazado')`,
    ),
    check("expediente_doc_size_check", sql`${t.sizeBytes} > 0`),
    foreignKey({
      name: "expediente_doc_org_exp_fk",
      columns: [t.organizationId, t.expedienteId],
      foreignColumns: [expediente.organizationId, expediente.id],
    }).onDelete("cascade"),
  ]
);

/** Historial inmutable de carga y revisión de cada documento privado. */
export const expedienteDocumentoEvento = pgTable(
  "expediente_documento_evento",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    documentoId: varchar("documento_id", { length: 255 }).notNull(),
    eventType: varchar("event_type", { length: 40 }).notNull(),
    fromStatus: varchar("from_status", { length: 20 }),
    toStatus: varchar("to_status", { length: 20 }).notNull(),
    notes: text("notes"),
    idempotencyKey: varchar("idempotency_key", { length: 240 }).notNull(),
    requestHash: varchar("request_hash", { length: 64 }).notNull(),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("expediente_doc_evento_org_id_uq").on(t.organizationId, t.id),
    uniqueIndex("expediente_doc_evento_org_idempotency_uq").on(
      t.organizationId,
      t.idempotencyKey,
    ),
    index("expediente_doc_evento_org_doc_time_idx").on(
      t.organizationId,
      t.documentoId,
      t.createdAt,
    ),
    check(
      "expediente_doc_evento_type_check",
      sql`${t.eventType} in ('documento_subido', 'documento_estado_actualizado')`,
    ),
    check(
      "expediente_doc_evento_from_status_check",
      sql`${t.fromStatus} is null or ${t.fromStatus} in ('pendiente', 'en_revision', 'aprobado', 'rechazado')`,
    ),
    check(
      "expediente_doc_evento_to_status_check",
      sql`${t.toStatus} in ('pendiente', 'en_revision', 'aprobado', 'rechazado')`,
    ),
    foreignKey({
      name: "expediente_doc_evento_org_doc_fk",
      columns: [t.organizationId, t.documentoId],
      foreignColumns: [expedienteDocumento.organizationId, expedienteDocumento.id],
    }).onDelete("cascade"),
  ]
);

/** 0102 — Visitas inmobiliarias (10 estados, 4 tipos) + historial de eventos. */
export const visitaInmobiliaria = pgTable(
  "visita_inmobiliaria",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    propertyId: varchar("property_id", { length: 255 }).notNull(),
    listingId: varchar("listing_id", { length: 255 }),
    leadId: varchar("lead_id", { length: 255 }).references(() => lead.id, {
      onDelete: "set null",
    }),
    contactId: varchar("contact_id", { length: 255 }),
    advisorUserId: varchar("advisor_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    bookingId: varchar("booking_id", { length: 255 }).references(() => booking.id, {
      onDelete: "set null",
    }),
    kind: varchar("kind", { length: 30 }).notNull().default("visita"),
    status: varchar("status", { length: 30 }).notNull().default("pendiente"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(60),
    notes: text("notes"),
    createdBy: varchar("created_by", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("visita_org_id_uq").on(t.organizationId, t.id),
    index("visita_org_sched_idx").on(t.organizationId, t.scheduledAt),
    index("visita_org_advisor_idx").on(t.organizationId, t.advisorUserId),
  ]
);

export const visitaInmobiliariaEvento = pgTable(
  "visita_inmobiliaria_evento",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    visitaId: varchar("visita_id", { length: 255 }).notNull(),
    fromStatus: varchar("from_status", { length: 30 }),
    toStatus: varchar("to_status", { length: 30 }).notNull(),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    reason: varchar("reason", { length: 500 }),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("visita_evento_org_visita_idx").on(t.organizationId, t.visitaId, t.createdAt),
    foreignKey({
      name: "visita_evento_org_visita_fk",
      columns: [t.organizationId, t.visitaId],
      foreignColumns: [visitaInmobiliaria.organizationId, visitaInmobiliaria.id],
    }).onDelete("cascade"),
  ]
);

/** 0102 — Registro de descargas y envíos de fichas técnicas PDF para reportes. */
export const fichaPdfEvento = pgTable(
  "ficha_pdf_evento",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    propertyId: varchar("property_id", { length: 255 }).notNull(),
    actorUserId: varchar("actor_user_id", { length: 255 }).references(() => user.id, {
      onDelete: "set null",
    }),
    action: varchar("action", { length: 20 }).notNull().default("descargada"),
    recipient: varchar("recipient", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("ficha_pdf_org_time_idx").on(t.organizationId, t.createdAt),
    foreignKey({
      name: "ficha_pdf_org_property_fk",
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [property.organizationId, property.id],
    }).onDelete("cascade"),
  ]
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
    /** Embudo al que pertenece la etapa; `general` conserva las etapas heredadas. */
    pipelineKey: varchar("pipeline_key", { length: 30 })
      .notNull()
      .default("general"),
    /** Clave estable de la etapa dentro del embudo (para semillas y contratos). */
    stageKey: varchar("stage_key", { length: 50 }).notNull().default(""),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("stage_org_pos_idx").on(t.organizationId, t.position),
    uniqueIndex("pipeline_stage_org_pipeline_stage_uq").on(
      t.organizationId,
      t.pipelineKey,
      t.stageKey
    ),
    index("pipeline_stage_org_pipeline_pos_idx").on(
      t.organizationId,
      t.pipelineKey,
      t.position
    ),
  ]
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
    /** Inmueble asociado al trato; la FK compuesta impide vincular otro tenant. */
    propertyId: varchar("property_id", { length: 255 }),
    position:   integer("position").notNull().default(0),
    amountCents:   integer("amount_cents"),
    currency: varchar("currency", { length: 10 }),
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
    index("lead_org_property_idx").on(t.organizationId, t.propertyId),
    foreignKey({
      name: "lead_org_property_fk",
      columns: [t.organizationId, t.propertyId],
      foreignColumns: [property.organizationId, property.id],
    }).onDelete("restrict"),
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


/** Historial append-only de asignaciones de leads (032). */
export const leadAsignacionEvento = pgTable(
  "lead_asignacion_evento",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    leadId: varchar("lead_id", { length: 255 })
      .notNull()
      .references(() => lead.id, { onDelete: "cascade" }),
    assignedUserId: varchar("assigned_user_id", { length: 255 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    assignedByUserId: varchar("assigned_by_user_id", { length: 255 }).references(
      () => user.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    /** Orden monotónico de asignación; el timestamp puede empatar. */
    sequence: bigint("sequence", { mode: "number" })
      .notNull()
      .default(sql`nextval('lead_asignacion_evento_seq')`),
  },
  (t) => [
    index("lead_asignacion_org_lead_idx").on(t.organizationId, t.leadId, t.createdAt),
    index("lead_asignacion_org_lead_latest_idx").on(
      t.organizationId,
      t.leadId,
      t.createdAt.desc(),
      t.id.desc()
    ),
    index("lead_asignacion_org_lead_sequence_idx").on(
      t.organizationId,
      t.leadId,
      t.sequence.desc(),
      t.id.desc()
    ),
    index("lead_asignacion_org_user_idx").on(t.organizationId, t.assignedUserId),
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
      .notNull()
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
      .on(t.organizationId, t.conversationId, t.ruleId)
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
    maxDaysAhead:   integer("max_days_ahead").notNull().default(7),
    timezone: varchar("timezone", { length: 50 })
      .notNull()
      .default("America/Mexico_City"),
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
    source: varchar("source", { length: 20 })
      .notNull()
      .default("manual"),
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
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
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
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
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("booking_org_when_idx").on(t.organizationId, t.scheduledAt),
    index("booking_project_idx").on(t.projectId),
    index("booking_org_status_idx").on(t.organizationId, t.status),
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
    uniqueIndex("booking_org_active_slot_idx")
      .on(t.organizationId, t.scheduledAt)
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
    projectId: varchar("project_id", { length: 255 })
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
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
    googleEventId: varchar("google_event_id", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("project_task_org_idx").on(t.organizationId),
    index("project_task_project_idx").on(t.projectId),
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
    unitPrice: integer("unit_price").notNull().default(0),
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
    description: text("description"),
    shortDescription: varchar("short_description", { length: 500 }),
    longDescription: text("long_description"),
    /** URL pública del producto (sitio web, marketplace, tienda). */
    websiteUrl: varchar("website_url", { length: 1024 }),
    /** Piezas disponibles. null = sin control de inventario (mostrar "consultar"). */
    stock: integer("stock"),
    price:   integer("price").notNull().default(0),
    currency: varchar("currency", { length: 10 }).notNull().default("MXN"),
    available: boolean("available").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("catalog_product_org_idx").on(t.organizationId),
  ]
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
    /** Descripción para lectores de pantalla y para la ficha del bot. */
    altText: varchar("alt_text", { length: 255 }),
    /** Orden en la tira de la ficha. Empieza en 0; sin unicidad: manda `created_at`. */
    position: integer("position").notNull().default(0),
    isPrimary: boolean("is_primary").notNull().default(false),
    /** Miembro que la subió. Para "quién cambió la foto" en el registro de actividad. */
    uploadedBy: varchar("uploaded_by", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("product_image_product_idx").on(t.productId, t.position),
    index("product_image_org_idx").on(t.organizationId),
    uniqueIndex("product_image_primary_uq").on(t.productId).where(sql`${t.isPrimary}`),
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
    subtotal:   integer("subtotal").notNull().default(0),
    discountType: varchar("discount_type", { length: 20 }),
    discountValue:   integer("discount_value"),
    discountAmount:   integer("discount_amount").notNull().default(0),
    taxRate:   integer("tax_rate").notNull().default(16),
    taxAmount:   integer("tax_amount").notNull().default(0),
    total:   integer("total").notNull().default(0),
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
    unitPrice:   integer("unit_price").notNull().default(0),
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
    actorId: varchar("actor_id", { length: 255 }),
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
    createdBy: varchar("created_by", { length: 255 }),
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
    actorId: varchar("actor_id", { length: 255 }),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("service_order_event_org_idx").on(t.organizationId, t.createdAt),
    index("service_order_event_order_idx").on(t.serviceOrderId, t.createdAt),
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
    contactId: varchar("contact_id", { length: 255 }).references(
      () => contact.id,
      { onDelete: "set null" }
    ),
    concept: varchar("concept", { length: 255 }).notNull(),
    totalAmount:   integer("total_amount").notNull().default(0),
    paidAmount:   integer("paid_amount").notNull().default(0),
    dueDate: timestamp("due_date"),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("pendiente"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("charge_org_idx").on(t.organizationId),
    index("charge_contact_idx").on(t.contactId),
    index("charge_status_idx").on(t.status),
    uniqueIndex("charge_quote_uq").on(t.organizationId, t.quoteId),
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
    fecha: timestamp("fecha").notNull().defaultNow(),
    monto:   integer("monto").notNull(),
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
    index("payment_org_idx").on(t.organizationId),
    index("payment_charge_idx").on(t.chargeId),
    index("payment_fecha_idx").on(t.fecha),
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
    descripcion: varchar("descripcion", { length: 255 }).notNull(),
    categoria: varchar("categoria", { length: 100 }).notNull(),
    proveedor: varchar("proveedor", { length: 255 }),
    monto:   integer("monto").notNull(),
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
    campaignId: varchar("campaign_id", { length: 255 }),
    seen: boolean("seen").notNull().default(false),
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
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    userId: varchar("user_id", { length: 255 }).notNull(),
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
    organizationId: varchar("organization_id", { length: 255 }).notNull(),
    userId: varchar("user_id", { length: 255 }).notNull(),
    workStartHour: integer("work_start_hour").notNull().default(9),
    workEndHour: integer("work_end_hour").notNull().default(17),
    timezone: varchar("timezone", { length: 64 }).notNull().default("America/Mexico_City"),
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

/** Actividades comerciales de prospección (llamadas, correos, visitas…). */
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

/** Bucket atómico de rate limit compartido entre réplicas del monolito. */
export const rateLimitBucket = pgTable("rate_limit_bucket", {
  key: varchar("key", { length: 255 }).primaryKey(),
  windowStartedAt: timestamp("window_started_at").notNull(),
  count: integer("count").notNull().default(0),
  expiresAt: timestamp("expires_at").notNull(),
});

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
