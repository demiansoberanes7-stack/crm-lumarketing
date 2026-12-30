import { isSuspended } from "@/server/saas/access";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { canManageTeam } from "@/lib/auth/team-roles";
import { mcpAccessToken, mcpAuthorizationCode, mcpOauthClient, mcpPersonalToken, mcpRefreshToken, member } from "@/lib/db/schema";
import { fetchClientMetadata, isSafeRedirectUri, redirectUriMatches } from "@/server/mcp/client-metadata";

/**
 * Los tres permisos que se le ofrecen a cualquier asistente. Los detallados
 * (`crm.contacts.read`…) siguen valiendo para quien ya los pide.
 */
export const CRM_SCOPES = ["crm:read", "crm:write", "crm:send"] as const;
export type CrmScope = (typeof CRM_SCOPES)[number];

/** `crm:read` también abre las consultas que no tienen herramienta `crm_*` propia. */
export const INCLUDED_READS: ReadonlySet<string> = new Set(["crm.quotes.read", "crm.catalog.read", "crm.metrics.read"]);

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
  "crm:read",
  "crm.profile.read",
  "crm.contacts.read",
  "crm.pipeline.read",
  "crm.quotes.read",
  "crm.catalog.read",
  "crm.conversations.read",
]);

export function scopesForRole(scopes: string[], role: string): string[] {
  if (!canManageTeam(role)) return scopes.filter((scope) => ADVISOR_SCOPES.has(scope));
  // Cambiar y enviar por MCP es solo del propietario.
  return role === "owner" ? scopes : scopes.filter((scope) => scope !== "crm:write" && scope !== "crm:send");
}

/** Lo que un permiso concedido abre de verdad, ya con el rol de hoy. */
function effectiveScopes(granted: string, role: string): Set<string> {
  const scopes = granted.split(" ").filter(Boolean);
  return new Set(scopesForRole(scopes.includes("crm:read") ? [...scopes, ...INCLUDED_READS] : scopes, role));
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
  /** El token con el que entró: lleva su propio límite de llamadas. */
  tokenId: string;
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
 * El asistente pide los permisos que se nombran aquí; cuáles se dan lo decide la
 * persona en la pantalla de permiso, donde enviar viene sin marcar.
 */
export function unauthorizedChallengeResponse(invalidToken = false): Response {
  const error = invalidToken ? 'error="invalid_token", ' : "";
  return new Response(null, {
    status: 401,
    headers: {
      "WWW-Authenticate": `Bearer ${error}resource_metadata="${protectedResourceMetadataUrl()}", scope="${advertisedScopes().join(" ")}"`,
    },
  });
}

/** El token vale, pero no alcanza para esta herramienta: 403 y no se ejecuta nada. */
export function insufficientScopeResponse(scope: string, id: unknown = null): Response {
  const message = `Esta conexión no tiene el permiso ${scope}.`;
  return Response.json(
    { jsonrpc: "2.0", id: typeof id === "string" || typeof id === "number" ? id : null, error: { code: -32001, message: `insufficient_scope: ${message}` } },
    {
      status: 403,
      headers: {
        "WWW-Authenticate": `Bearer error="insufficient_scope", scope="${scope}", resource_metadata="${protectedResourceMetadataUrl()}"`,
      },
    }
  );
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

/** Lo que se anuncia a los asistentes. */
export function advertisedScopes(): CrmScope[] {
  return CRM_SCOPES.filter((scope) => actionKindEnabled(scope.slice("crm:".length) as McpActionKind));
}

/** Todo lo que se acepta, con los permisos detallados. */
export function supportedScopes(): string[] {
  const scopes: string[] = [...advertisedScopes(), ...MCP_READ_SCOPES];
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
    // Varios clientes lo piden siempre; aquí toda conexión se puede renovar.
    .filter((value) => value && value !== "offline_access");
  const unique = [...new Set(requested)];
  const allowed = supportedScopes();
  const invalid = unique.filter((value) => !allowed.includes(value));
  if (invalid.length > 0) throw new Error(`Unsupported MCP scope: ${invalid.join(", ")}`);
  return unique.length > 0 ? unique : ["crm:read"];
}

export function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function randomSecret(): string {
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

/** A qué dominios puede volver un cliente que se registra solo. Las apps del propio equipo no necesitan estar. */
const DCR_HOSTS = "chatgpt.com,claude.ai,claude.com,cursor.com,vscode.dev";

function dcrAllowedHosts(): string[] {
  const configured = (process.env.MCP_DCR_ALLOWED_HOSTS ?? DCR_HOSTS)
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return configured.length > 0 ? configured : DCR_HOSTS.split(",");
}

function isDcrRedirectUriAllowed(redirectUri: string): boolean {
  if (isAllowedRedirectUri(redirectUri)) return true;
  try {
    const url = new URL(redirectUri);
    if (url.protocol !== "https:") return isSafeRedirectUri(redirectUri);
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
  if (clientId.startsWith("https://")) return (await fetchClientMetadata(clientId))?.name ?? clientId;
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
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  };
}

/**
 * Cliente permitido: ChatGPT o la lista del entorno, cualquiera que publique su
 * documento de identidad (CIMD) o uno registrado (DCR).
 */
export async function clientIsAllowed(clientId: string): Promise<boolean> {
  if (isAllowedClient(clientId)) return true;
  if (clientId.startsWith("https://")) return (await fetchClientMetadata(clientId)) !== null;
  if (!mcpDcrEnabled()) return false;
  return (await findRegisteredClient(clientId)) !== null;
}

/**
 * La dirección de regreso tiene que ser una de las que declaró ese cliente.
 */
export async function redirectUriIsAllowed(
  clientId: string,
  redirectUri: string
): Promise<boolean> {
  if (isAllowedClient(clientId)) return isAllowedRedirectUri(redirectUri);
  if (clientId.startsWith("https://")) {
    const client = await fetchClientMetadata(clientId);
    return client !== null && redirectUriMatches(client.redirectUris, redirectUri);
  }
  if (!mcpDcrEnabled()) return false;
  const client = await findRegisteredClient(clientId);
  return client !== null && redirectUriMatches(client.redirectUris.split(" ").filter(Boolean), redirectUri);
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
  codeVerifier: string;
}): Promise<IssuedTokens | null> {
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
        eq(mcpAuthorizationCode.resource, mcpResourceUrl()),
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

  return issueTokens({ ...code, clientName: await clientDisplayName(code.clientId) });
}

export type IssuedTokens = { accessToken: string; refreshToken: string; expiresIn: number; scopes: string[] };

const ACCESS_SECONDS = 60 * 60;
/** Una conexión que no se usa en 60 días se cierra sola. */
const REFRESH_MS = 60 * 86_400_000;

async function issueTokens(grant: {
  clientId: string;
  clientName: string | null;
  resource: string;
  scopes: string;
  userId: string;
  organizationId: string;
}): Promise<IssuedTokens> {
  const db = getDb();
  const { clientId, clientName, resource, scopes, userId, organizationId } = grant;
  const accessToken = randomSecret();
  const refreshToken = randomSecret();
  await db.transaction(async (tx) => {
    await tx.insert(mcpAccessToken).values({
      id: newId("mcpToken"), tokenHash: hash(accessToken), clientId, resource, scopes, userId, organizationId,
      expiresAt: new Date(Date.now() + ACCESS_SECONDS * 1000),
    });
    await tx.insert(mcpRefreshToken).values({
      id: newId("mcpRefresh"), tokenHash: hash(refreshToken), clientId, clientName, resource, scopes, userId, organizationId,
      expiresAt: new Date(Date.now() + REFRESH_MS),
    });
    // Marca al cliente como vivo: el mantenimiento solo poda clientes muertos.
    await tx.update(mcpOauthClient).set({ lastUsedAt: new Date() }).where(eq(mcpOauthClient.clientId, clientId));
  });
  return { accessToken, refreshToken, expiresIn: ACCESS_SECONDS, scopes: scopes.split(" ").filter(Boolean) };
}

/** Cierra una conexión: ni sus accesos ni sus renovaciones vuelven a servir. */
export async function disconnectClient(owner: { userId: string; organizationId: string }, clientId: string): Promise<boolean> {
  const db = getDb();
  const refresh = await db.delete(mcpRefreshToken)
    .where(and(eq(mcpRefreshToken.organizationId, owner.organizationId), eq(mcpRefreshToken.userId, owner.userId), eq(mcpRefreshToken.clientId, clientId)))
    .returning({ id: mcpRefreshToken.id });
  const access = await db.delete(mcpAccessToken)
    .where(and(eq(mcpAccessToken.organizationId, owner.organizationId), eq(mcpAccessToken.userId, owner.userId), eq(mcpAccessToken.clientId, clientId)))
    .returning({ id: mcpAccessToken.id });
  return refresh.length + access.length > 0;
}

/**
 * Cambia un token de renovación por un par nuevo. Cada uno sirve una vez: si
 * aparece usado, alguien más lo tiene y se cierra la conexión completa.
 */
export async function exchangeRefreshToken(input: { refreshToken: string; clientId: string }): Promise<IssuedTokens | null> {
  const db = getDb();
  const now = new Date();
  const [row] = await db.select().from(mcpRefreshToken)
    .where(and(eq(mcpRefreshToken.tokenHash, hash(input.refreshToken)), eq(mcpRefreshToken.clientId, input.clientId)))
    .limit(1);
  if (!row || row.expiresAt <= now || row.resource !== mcpResourceUrl()) return null;
  const [claimed] = row.usedAt ? [] : await db.update(mcpRefreshToken).set({ usedAt: now })
    .where(and(eq(mcpRefreshToken.id, row.id), isNull(mcpRefreshToken.usedAt)))
    .returning({ id: mcpRefreshToken.id });
  if (!claimed) {
    await disconnectClient(row, row.clientId);
    return null;
  }
  return issueTokens(row);
}

/** Así empieza un token personal: se distingue de uno de OAuth sin consultar nada. */
export const PERSONAL_TOKEN_PREFIX = "arveo_mcp_";
const TOUCH_MS = 5 * 60_000;

async function findPersonalToken(token: string) {
  const [row] = await getDb()
    .select({
      tokenId: mcpPersonalToken.id,
      userId: mcpPersonalToken.userId,
      organizationId: mcpPersonalToken.organizationId,
      scopes: mcpPersonalToken.scopes,
      clientId: mcpPersonalToken.name,
      lastUsedAt: mcpPersonalToken.lastUsedAt,
      role: member.role,
    })
    .from(mcpPersonalToken)
    .innerJoin(member, and(eq(member.userId, mcpPersonalToken.userId), eq(member.organizationId, mcpPersonalToken.organizationId)))
    .where(and(
      eq(mcpPersonalToken.tokenHash, hash(token)),
      isNull(mcpPersonalToken.revokedAt),
      or(isNull(mcpPersonalToken.expiresAt), gt(mcpPersonalToken.expiresAt, new Date()))
    ))
    .limit(1);
  if (!row) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > TOUCH_MS) {
    await getDb().update(mcpPersonalToken).set({ lastUsedAt: new Date() }).where(eq(mcpPersonalToken.id, row.tokenId));
  }
  return { ...row, clientId: `token:${row.clientId}` };
}

async function findAccessToken(token: string) {
  const [row] = await getDb()
    .select({
      tokenId: mcpAccessToken.id,
      userId: mcpAccessToken.userId,
      organizationId: mcpAccessToken.organizationId,
      scopes: mcpAccessToken.scopes,
      clientId: mcpAccessToken.clientId,
      role: member.role,
    })
    .from(mcpAccessToken)
    // Quien ya no es del equipo pierde el acceso al instante, no al vencer el token.
    .innerJoin(member, and(eq(member.userId, mcpAccessToken.userId), eq(member.organizationId, mcpAccessToken.organizationId)))
    .where(and(
      eq(mcpAccessToken.tokenHash, hash(token)),
      // Emitido para este servidor y no para otro.
      eq(mcpAccessToken.resource, mcpResourceUrl()),
      isNull(mcpAccessToken.revokedAt),
      gt(mcpAccessToken.expiresAt, new Date())
    ))
    .limit(1);
  return row ?? null;
}

export async function resolveMcpBearerToken(request: Request): Promise<McpPrincipal | null> {
  const token = /^Bearer +(\S+)$/i.exec(request.headers.get("authorization")?.trim() ?? "")?.[1];
  if (!token) return null;
  const row = await (token.startsWith(PERSONAL_TOKEN_PREFIX) ? findPersonalToken(token) : findAccessToken(token));
  if (!row || await isSuspended(row.organizationId)) return null;
  return {
    tokenId: row.tokenId,
    userId: row.userId,
    organizationId: row.organizationId,
    clientId: row.clientId,
    role: row.role,
    scopes: effectiveScopes(row.scopes, row.role),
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
