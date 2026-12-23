/**
 * WordPress Connect (protocolo lumark-connect) — permisos y política de publicación.
 *
 * El CRM los concede; WordPress solo puede activar lo concedido. Las claves
 * pueden limitar aún más su propio conjunto, pero nunca ampliarlo.
 */

export const CONNECT_PERMISSIONS = [
  "inventory.read",
  "property.read",
  "photo.read",
  "price.read",
  "features.read",
  "availability.read",
  "advisor.read",
  "lead.create",
  "panel.write",
  "record.update",
  "record.delete",
  "webhook.receive",
] as const;

/**
 * Lo único que WordPress puede escribir: solicitudes del formulario público y
 * altas hechas desde el panel. El dueño lo enciende por sitio, en un solo paso.
 */
export const CONNECT_WRITE_PERMISSIONS = ["lead.create", "panel.write"] as const;

export type ConnectPermission = (typeof CONNECT_PERMISSIONS)[number];

/** Datos que jamás salen del CRM, ni aunque el administrador los seleccione. */
export const CONNECT_PRIVATE_FIELDS = [
  "cost",
  "costSummary",
  "commission",
  "owner",
  "documents",
  "internalNotes",
  "organizationId",
  "userId",
] as const;

/** Campos públicos disponibles, mapeados desde catalog_product y sus fotos. */
export const CONNECT_PUBLIC_FIELDS = [
  "id",
  "name",
  "descripcion",
  "tipo",
  "estado",
  "precio",
  "moneda",
  "caracteristicas",
  "fotoPrincipal",
  "galeria",
  "disponibilidad",
  "destacada",
] as const;

/** Permisos y campos con los que se crea una integración desde el formulario simple. */
export const CONNECT_DEFAULT_PERMISSIONS = [
  "inventory.read",
  "property.read",
  "photo.read",
  "price.read",
  "features.read",
  "availability.read",
  "webhook.receive",
  ...CONNECT_WRITE_PERMISSIONS,
] as const;

export const CONNECT_DEFAULT_FIELDS = [
  "id",
  "name",
  "descripcion",
  "tipo",
  "estado",
  "precio",
  "moneda",
  "caracteristicas",
  "fotoPrincipal",
  "galeria",
  "disponibilidad",
  "destacada",
] as const;

export const CONNECT_EVENTS = [
  "propiedad.creada",
  "propiedad.actualizada",
  "propiedad.eliminada",
  "precio.cambiado",
  "disponibilidad.cambiada",
  "fotos.cambiadas",
  "propiedad.publicada",
  "propiedad.despublicada",
  "permisos.cambiados",
  "integracion.revocada",
  "webhook.prueba",
] as const;

export type ConnectEvent = (typeof CONNECT_EVENTS)[number];

export const CONNECT_WEBHOOK_HEADERS = {
  event: "X-Lumark-Event",
  delivery: "X-Lumark-Delivery",
  timestamp: "X-Lumark-Timestamp",
  signature: "X-Lumark-Signature",
} as const;

/** Credencial de sesión individual: jamás una contraseña del CRM. */
export const CONNECT_USER_TOKEN_HEADER = "X-Lumark-User-Token";
export const CONNECT_USER_TOKEN_PREFIX = "lmk_u_";
export const CONNECT_USER_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const CONNECT_RATE_LIMIT = { windowMs: 60_000, max: 120 } as const;
export const CONNECT_MAX_RETRIES = 3;
export const CONNECT_RETRY_DELAYS_MS = [5_000, 30_000, 120_000] as const;

/** Contrato versionado: el plugin descubre todo desde /integrations. */
export const CONNECT_API_VERSION = "1.3.0";
export const CONNECT_ENDPOINTS = {
  handshake: "/api/connect/v1/integrations",
  inventory: "/api/connect/v1/inventory",
  property: "/api/connect/v1/inventory/{id}",
  webhookRegister: "/api/connect/v1/webhooks/register",
  report: "/api/connect/v1/report",
  me: "/api/connect/v1/me",
  overview: "/api/connect/v1/overview",
  userToken: "/api/connect/v1/user-token",
  panel: "/api/connect/v1/panel",
  leads: "/api/connect/v1/leads",
} as const;
export const CONNECT_CAPABILITIES = [
  "inventory.paged",
  "property.detail",
  "webhooks.register",
  "webhooks.signed",
  "permissions.discovery",
  "fields.discovery",
  "user.session",
  "user.scoped-overview",
  "panel.key-access",
  "panel.write",
  "leads.create",
] as const;
