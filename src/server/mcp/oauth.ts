import { isSuspended } from "@/server/saas/access";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { canManageTeam } from "@/lib/auth/team-roles";
import { mcpAccessToken, mcpAuthorizationCode, mcpOauthClient, member } from "@/lib/db/schema";

export const MCP_READ_SCOPES = [
  "crm.profile.read",
  "crm.contacts.read",
  "crm.pipeline.read",
  "crm.quotes.read",
  "crm.catalog.read",
  "crm.metrics.read",
  "crm.conversations.read",
  "crm.email.read",
  "crm.settings.read",
] as const;

export const MCP_WRITE_SCOPES = [
  "crm.contacts.write",
  "crm.pipeline.write",
  "crm.quotes.write",
  "crm.catalog.write",
] as const;

export const MCP_DELETE_SCOPES = ["crm.contacts.delete", "crm.quotes.delete"] as const;

export const MCP_SEND_SCOPES = [
  "crm.messages.send",
  "crm.quotes.send",
  "crm.email.send",
] as const;

export const MCP_ADMIN_SCOPES = ["crm.audit.read"] as const;

/**
 * Lo que un asesor puede leer por MCP. Cifras del negocio, cuentas de correo y
 * configuración son de administración también en las pantallas; contactos,
 * chats, embudo, cotizaciones e inventario salen filtrados a lo suyo.
 */
const ADVISOR_SCOPES: ReadonlySet<string> = new Set([
  "crm.profile.read",
  "crm.contacts.read",
  "crm.pipeline.read",
  "crm.quotes.read",
  "crm.catalog.read",
  "crm.conversations.read",
]);

export function scopesForRole(scopes: string[], role: string): string[] {
  return canManageTeam(role) ? scopes : scopes.filter((scope) => ADVISOR_SCOPES.has(scope));
}

export type McpReadScope = (typeof MCP_READ_SCOPES)[number];

export type McpActionKind = "read" | "write" | "delete" | "send" | "admin";

export type McpPrincipal = {
  userId: string;
  organizationId: string;
  /** Rol vigente en cada petición, no el que tenía al autorizar. */
  role: string;
  scopes: Set<string>;
  clientId: string;
};

function baseUrl(): string {
  const value = process.env.MCP_AUTH_BASE_URL?.trim() || process.env.APP_BASE_URL;
  if (!value) throw new Error("MCP_AUTH_BASE_URL or APP_BASE_URL is required");
  return new URL(value).toString().replace(/\/$/, "");
}

export function mcpResourceUrl(): string {
  const value = process.env.MCP_RESOURCE_URL;
  if (value) return new URL(value).toString().replace(/\/$/, "");
  return `${baseUrl()}/mcp`;
}

export function oauthIssuer(): string {
  const value = process.env.MCP_OAUTH_ISSUER;
  if (value) return new URL(value).toString().replace(/\/$/, "");
  return `${baseUrl()}/oauth`;
}

export function protectedResourceMetadataUrl(): string {
  return `${baseUrl()}/.well-known/oauth-protected-resource`;
}

/** `MCP_ENABLED=false` apaga por completo la conexión con asistentes de IA. */
export function mcpEnabled(): boolean {
  return process.env.MCP_ENABLED?.trim().toLowerCase() !== "false";
}

export function mcpDisabledResponse(): Response {
  return Response.json({ error: "not_found" }, { status: 404 });
}

export function mcpDcrEnabled(): boolean {
  return process.env.MCP_DCR_ENABLED === "true";
}

/**
 * Reto OAuth 2.1 para peticiones MCP sin token (RFC 9728 + MCP 2025-06-18).
 * ChatGPT usa este 401/WWW-Authenticate para disparar el flujo de autorización.
 */
export function unauthorizedChallengeResponse(): Response {
  return new Response(null, {
    status: 401,
    headers: {
      "WWW-Authenticate": `Bearer resource_metadata="${protectedResourceMetadataUrl()}"`,
    },
  });
}

export function actionKindEnabled(kind: McpActionKind): boolean {
  switch (kind) {
    case "read":
      return true;
    case "write":
      return process.env.MCP_WRITE_ENABLED === "true";
    case "delete":
      return process.env.MCP_DELETE_ENABLED === "true";
    case "send":
      return process.env.MCP_SEND_ENABLED === "true";
    case "admin":
      return process.env.MCP_ADMIN_ENABLED === "true";
  }
}

export function supportedScopes(): string[] {
  const scopes: string[] = [...MCP_READ_SCOPES];
  if (actionKindEnabled("write")) scopes.push(...MCP_WRITE_SCOPES);
  if (actionKindEnabled("delete")) scopes.push(...MCP_DELETE_SCOPES);
  if (actionKindEnabled("send")) scopes.push(...MCP_SEND_SCOPES);
  if (actionKindEnabled("admin")) scopes.push(...MCP_ADMIN_SCOPES);
  return scopes;
}

export function normalizeScopes(scope: string | null | undefined): string[] {
  const requested = (scope ?? "")
    .split(/\s+/)
    .map((value) => value.trim())
    .filter(Boolean);
  const unique = [...new Set(requested)];
  const allowed = supportedScopes();
  const invalid = unique.filter((value) => !allowed.includes(value));
  if (invalid.length > 0) throw new Error(`Unsupported MCP scope: ${invalid.join(", ")}`);
  return unique.length > 0 ? unique : [...MCP_READ_SCOPES];
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function randomSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function isAllowedClient(clientId: string): boolean {
  const configured = (process.env.MCP_ALLOWED_CLIENT_IDS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (configured.includes(clientId)) return true;
  return clientId === "https://chatgpt.com/oauth/client.json" ||
    clientId.startsWith("https://chatgpt.com/oauth/");
}

export function isAllowedRedirectUri(redirectUri: string): boolean {
  const configured = (process.env.MCP_ALLOWED_REDIRECT_URIS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (configured.includes(redirectUri)) return true;
  try {
    const url = new URL(redirectUri);
    return url.protocol === "https:" &&
      url.hostname === "chatgpt.com" &&
      (url.pathname === "/connector_platform_oauth_redirect" ||
        url.pathname.startsWith("/connector/oauth/"));
  } catch {
    return false;
  }
}

function dcrAllowedHosts(): string[] {
  const configured = (process.env.MCP_DCR_ALLOWED_HOSTS ?? "chatgpt.com")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return configured.length > 0 ? configured : ["chatgpt.com"];
}

function isDcrRedirectUriAllowed(redirectUri: string): boolean {
  if (isAllowedRedirectUri(redirectUri)) return true;
  try {
    const url = new URL(redirectUri);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return dcrAllowedHosts().some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
  } catch {
    return false;
  }
}

export function validateRegistrationRedirectUris(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("redirect_uris must be a non-empty array");
  }
  const uris = value.map((uri) => {
    if (typeof uri !== "string") throw new Error("redirect_uris must contain strings");
    if (!isDcrRedirectUriAllowed(uri)) throw new Error(`redirect_uri not allowed: ${uri}`);
    return uri;
  });
  return [...new Set(uris)];
}

/** Nombre con el que se presenta la aplicación en la pantalla de permiso. */
export async function clientDisplayName(clientId: string): Promise<string> {
  if (clientId.startsWith("https://chatgpt.com/")) return "ChatGPT";
  const [row] = await getDb()
    .select({ clientName: mcpOauthClient.clientName })
    .from(mcpOauthClient)
    .where(eq(mcpOauthClient.clientId, clientId))
    .limit(1);
  return row?.clientName?.trim() || clientId;
}

async function findRegisteredClient(clientId: string) {
  const [row] = await getDb()
    .select({ redirectUris: mcpOauthClient.redirectUris })
    .from(mcpOauthClient)
    .where(eq(mcpOauthClient.clientId, clientId))
    .limit(1);
  return row ?? null;
}

export type RegisteredClient = {
  client_id: string;
  client_id_issued_at: number;
  client_name?: string;
  redirect_uris: string[];
  token_endpoint_auth_method: "none";
  grant_types: string[];
  response_types: string[];
};

export async function registerClient(input: {
  clientName?: string | null;
  redirectUris: string[];
}): Promise<RegisteredClient> {
  const clientId = newId("mcpClient");
  await getDb().insert(mcpOauthClient).values({
    id: clientId,
    clientId,
    clientName: input.clientName ?? null,
    redirectUris: input.redirectUris.join(" "),
  });
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    ...(input.clientName ? { client_name: input.clientName } : {}),
    redirect_uris: input.redirectUris,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code"],
    response_types: ["code"],
  };
}

/**
 * Cliente permitido por CIMD/patrón ChatGPT o por registro dinámico (DCR).
 */
export async function clientIsAllowed(clientId: string): Promise<boolean> {
  if (isAllowedClient(clientId)) return true;
  if (!mcpDcrEnabled()) return false;
  return (await findRegisteredClient(clientId)) !== null;
}

/**
 * La URI de redirección debe pertenecer al cliente (si fue registrado por DCR)
 * o cumplir el patrón ChatGPT.
 */
export async function redirectUriIsAllowed(
  clientId: string,
  redirectUri: string
): Promise<boolean> {
  if (isAllowedRedirectUri(redirectUri)) return true;
  if (!mcpDcrEnabled()) return false;
  const client = await findRegisteredClient(clientId);
  if (!client) return false;
  return client.redirectUris.split(" ").filter(Boolean).includes(redirectUri);
}

export async function createAuthorizationCode(input: {
  clientId: string;
  redirectUri: string;
  resource: string;
  codeChallenge: string;
  userId: string;
  organizationId: string;
  scopes: string[];
}): Promise<string> {
  const code = randomSecret();
  await getDb().insert(mcpAuthorizationCode).values({
    id: newId("mcpCode"),
    codeHash: hash(code),
    clientId: input.clientId,
    redirectUri: input.redirectUri,
    resource: input.resource,
    codeChallenge: input.codeChallenge,
    codeChallengeMethod: "S256",
    scopes: input.scopes.join(" "),
    userId: input.userId,
    organizationId: input.organizationId,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
  });
  return code;
}

export async function exchangeAuthorizationCode(input: {
  code: string;
  clientId: string;
  redirectUri: string;
  resource: string;
  codeVerifier: string;
}): Promise<{ accessToken: string; expiresIn: number; scopes: string[] } | null> {
  const db = getDb();
  const now = new Date();
  const [code] = await db
    .select()
    .from(mcpAuthorizationCode)
    .where(
      and(
        eq(mcpAuthorizationCode.codeHash, hash(input.code)),
        eq(mcpAuthorizationCode.clientId, input.clientId),
        eq(mcpAuthorizationCode.redirectUri, input.redirectUri),
        eq(mcpAuthorizationCode.resource, input.resource),
        isNull(mcpAuthorizationCode.usedAt),
        gt(mcpAuthorizationCode.expiresAt, now)
      )
    )
    .limit(1);
  if (!code || code.codeChallengeMethod !== "S256") return null;

  const verifierChallenge = createHash("sha256")
    .update(input.codeVerifier)
    .digest("base64url");
  if (verifierChallenge !== code.codeChallenge) return null;

  const [claimed] = await db
    .update(mcpAuthorizationCode)
    .set({ usedAt: now })
    .where(
      and(
        eq(mcpAuthorizationCode.id, code.id),
        isNull(mcpAuthorizationCode.usedAt)
      )
    )
    .returning({ id: mcpAuthorizationCode.id });
  if (!claimed) return null;

  const accessToken = randomSecret();
  const expiresIn = 60 * 60;
  await db.insert(mcpAccessToken).values({
    id: newId("mcpToken"),
    tokenHash: hash(accessToken),
    clientId: code.clientId,
    resource: code.resource,
    scopes: code.scopes,
    userId: code.userId,
    organizationId: code.organizationId,
    expiresAt: new Date(Date.now() + expiresIn * 1000),
  });
  // Marca al cliente como vivo: el mantenimiento solo poda clientes muertos.
  await db
    .update(mcpOauthClient)
    .set({ lastUsedAt: new Date() })
    .where(eq(mcpOauthClient.clientId, code.clientId));

  return {
    accessToken,
    expiresIn,
    scopes: code.scopes.split(" ").filter(Boolean),
  };
}

export async function resolveMcpBearerToken(
  request: Request
): Promise<McpPrincipal | null> {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  const token = authorization.slice("Bearer ".length).trim();
  if (!token) return null;

  const [row] = await getDb()
    .select({
      userId: mcpAccessToken.userId,
      organizationId: mcpAccessToken.organizationId,
      scopes: mcpAccessToken.scopes,
      clientId: mcpAccessToken.clientId,
      role: member.role,
    })
    .from(mcpAccessToken)
    // Quien ya no es del equipo pierde el acceso al instante, no al vencer el token.
    .innerJoin(
      member,
      and(
        eq(member.userId, mcpAccessToken.userId),
        eq(member.organizationId, mcpAccessToken.organizationId)
      )
    )
    .where(
      and(
        eq(mcpAccessToken.tokenHash, hash(token)),
        isNull(mcpAccessToken.revokedAt),
        gt(mcpAccessToken.expiresAt, new Date())
      )
    )
    .limit(1);
  if (!row || await isSuspended(row.organizationId)) return null;
  return {
    userId: row.userId,
    organizationId: row.organizationId,
    clientId: row.clientId,
    role: row.role,
    scopes: new Set(scopesForRole(row.scopes.split(" ").filter(Boolean), row.role)),
  };
}

export function hasMcpScope(principal: McpPrincipal, scope: string): boolean {
  return principal.scopes.has(scope);
}

export function oauthErrorRedirect(
  redirectUri: string,
  error: string,
  description: string,
  state: string | null
): Response {
  const target = new URL(redirectUri);
  target.searchParams.set("error", error);
  target.searchParams.set("error_description", description);
  if (state) target.searchParams.set("state", state);
  return Response.redirect(target);
}
