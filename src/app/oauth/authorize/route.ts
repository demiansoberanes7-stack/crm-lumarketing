import { getAuth } from "@/lib/auth";
import { resolveMembership } from "@/server/auth/on-signup";
import { consentPage } from "@/server/mcp/consent-page";
import {
  clientDisplayName,
  clientIsAllowed,
  createAuthorizationCode,
  mcpDisabledResponse,
  mcpEnabled,
  mcpResourceUrl,
  normalizeScopes,
  oauthErrorRedirect,
  redirectUriIsAllowed,
  scopesForRole,
} from "@/server/mcp/oauth";

export const dynamic = "force-dynamic";

type AuthorizationRequest = {
  clientId: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  resource: string;
  userId: string;
  userEmail: string;
  organizationId: string;
  scopes: string[];
};

/** Valida lo mismo al mostrar la pantalla y al aceptarla. */
async function readRequest(request: Request): Promise<AuthorizationRequest | Response> {
  const url = new URL(request.url);
  const clientId = url.searchParams.get("client_id") ?? "";
  const redirectUri = url.searchParams.get("redirect_uri") ?? "";
  const state = url.searchParams.get("state");
  const codeChallenge = url.searchParams.get("code_challenge") ?? "";
  const resource = url.searchParams.get("resource") ?? "";

  if (!(await clientIsAllowed(clientId)) || !(await redirectUriIsAllowed(clientId, redirectUri))) {
    return Response.json({ error: "invalid_request" }, { status: 400 });
  }
  if (url.searchParams.get("response_type") !== "code") {
    return oauthErrorRedirect(redirectUri, "unsupported_response_type", "Only authorization code is supported", state);
  }
  if (url.searchParams.get("code_challenge_method") !== "S256" || !codeChallenge) {
    return oauthErrorRedirect(redirectUri, "invalid_request", "PKCE S256 is required", state);
  }
  if (resource !== mcpResourceUrl()) {
    return oauthErrorRedirect(redirectUri, "invalid_target", "The resource does not match this MCP server", state);
  }

  let scopes: string[];
  try {
    scopes = normalizeScopes(url.searchParams.get("scope"));
  } catch (error) {
    return oauthErrorRedirect(redirectUri, "invalid_scope", error instanceof Error ? error.message : "Invalid scope", state);
  }

  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) {
    const login = new URL("/login", request.url);
    login.searchParams.set("callbackURL", request.url);
    return Response.redirect(login);
  }
  const membership = await resolveMembership(session.user.id);
  if (!membership) {
    return oauthErrorRedirect(redirectUri, "access_denied", "The user has no organization", state);
  }
  const granted = scopesForRole(scopes, membership.role);
  if (granted.length === 0) {
    return oauthErrorRedirect(redirectUri, "access_denied", "This role cannot grant the requested access", state);
  }

  return {
    clientId,
    redirectUri,
    state,
    codeChallenge,
    resource,
    userId: session.user.id,
    userEmail: session.user.email,
    organizationId: membership.organizationId,
    scopes: granted,
  };
}

/** A dónde va la información, en palabras: una app instalada no tiene dominio. */
function destinationName(url: URL): string {
  if (url.protocol === "https:") return url.host;
  return url.protocol === "http:" ? "una aplicación de esta computadora" : `la aplicación «${url.protocol.slice(0, -1)}» de este equipo`;
}

/** Pantalla de permiso: abrir el enlace ya no basta para dar acceso. */
export async function GET(request: Request): Promise<Response> {
  if (!mcpEnabled()) return mcpDisabledResponse();
  const input = await readRequest(request);
  if (input instanceof Response) return input;
  return consentPage({
    clientName: await clientDisplayName(input.clientId),
    destination: destinationName(new URL(input.redirectUri)),
    userEmail: input.userEmail,
    scopes: input.scopes,
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!mcpEnabled()) return mcpDisabledResponse();
  // Solo vale el botón de nuestra propia pantalla: otra página no puede
  // aceptar en nombre de quien tiene la sesión abierta.
  if (!isOwnForm(request)) {
    return Response.json({ error: "invalid_request" }, { status: 403 });
  }
  const input = await readRequest(request);
  if (input instanceof Response) return input;

  const form = await request.formData().catch(() => null);
  const chosen = new Set(form?.getAll("scope").map(String));
  const scopes = input.scopes.filter((scope) => chosen.has(scope));
  if (form?.get("decision") !== "allow" || scopes.length === 0) {
    return seeOther(oauthErrorRedirect(input.redirectUri, "access_denied", "The user denied the request", input.state));
  }

  const code = await createAuthorizationCode({
    clientId: input.clientId,
    redirectUri: input.redirectUri,
    resource: input.resource,
    codeChallenge: input.codeChallenge,
    userId: input.userId,
    organizationId: input.organizationId,
    scopes,
  });
  const callback = new URL(input.redirectUri);
  callback.searchParams.set("code", code);
  if (input.state) callback.searchParams.set("state", input.state);
  return Response.redirect(callback, 303);
}

function isOwnForm(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  // Safari anterior a 16.4 no manda Sec-Fetch-Site; ahí decide Origin.
  return site ? site === "same-origin" : request.headers.get("origin") === new URL(mcpResourceUrl()).origin;
}

/** Tras un POST, 303: con 302 algún navegador repetiría el POST en el destino. */
function seeOther(response: Response): Response {
  return Response.redirect(response.headers.get("location")!, 303);
}
