import { createMcpHandler } from "@modelcontextprotocol/server";
import { readLimitedBody } from "@/lib/http/body";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { withMcpPrincipal } from "@/server/mcp/context";
import {
  hasMcpScope,
  insufficientScopeResponse,
  mcpDisabledResponse,
  mcpEnabled,
  mcpResourceUrl,
  resolveMcpBearerToken,
  unauthorizedChallengeResponse,
  type McpPrincipal,
} from "@/server/mcp/oauth";
import { createMcpServer, requiredScope } from "@/server/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Servidor MCP por Streamable HTTP, sin sesión: cada petición crea su servidor y
 * no queda nada en memoria, así que un reinicio o varias copias no cortan a
 * nadie. El mismo punto atiende la revisión 2026-07-28 y las anteriores.
 */
const handler = createMcpHandler(() => createMcpServer(), {
  responseMode: "auto",
  onerror: (error) => console.error("[mcp]", error.message),
});

const MAX_BODY_BYTES = 256_000;
const MINUTE_MS = 60_000;

function rpcError(status: number, code: number, message: string, headers: Record<string, string> = {}): Response {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status, headers });
}

/** Otra página web no puede usar el servidor desde el navegador de una persona. */
function originAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const listed = (process.env.MCP_ALLOWED_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  return origin === new URL(mcpResourceUrl()).origin || listed.includes(origin);
}

/** CORS solo para los orígenes que el despliegue anotó en `MCP_ALLOWED_ORIGINS`. */
function withCors(request: Request, response: Response): Response {
  const origin = request.headers.get("origin");
  if (!origin || !originAllowed(request)) return response;
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-expose-headers", "WWW-Authenticate");
  headers.append("vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
}

const perMinute = (value: string | undefined, normal: number) => {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : normal;
};

async function overLimit(principal: McpPrincipal): Promise<boolean> {
  const max = perMinute(process.env.MCP_RATE_LIMIT_PER_MINUTE, 60);
  const [token, person] = await Promise.all([
    checkDistributedRateLimit(`mcp:token:${principal.tokenId}`, { windowMs: MINUTE_MS, max }),
    checkDistributedRateLimit(`mcp:user:${principal.organizationId}:${principal.userId}`, { windowMs: MINUTE_MS, max: max * 2 }),
  ]);
  return !token.allowed || !person.allowed;
}

/** Permiso que le falta a esta llamada, antes de ejecutar nada. */
function missingScope(principal: McpPrincipal, body: unknown): { scope: string; id: unknown } | null {
  for (const message of Array.isArray(body) ? body : [body]) {
    const call = message as { id?: unknown; method?: unknown; params?: { name?: unknown } } | null;
    if (call?.method !== "tools/call" || typeof call.params?.name !== "string") continue;
    const scope = requiredScope(call.params.name);
    if (scope && !hasMcpScope(principal, scope)) return { scope, id: call.id };
  }
  return null;
}

async function serve(request: Request): Promise<Response> {
  if (!mcpEnabled()) return mcpDisabledResponse();
  if (!originAllowed(request)) return rpcError(403, -32000, "Origen no permitido.");
  const principal = await resolveMcpBearerToken(request);
  if (!principal) return unauthorizedChallengeResponse(request.headers.has("authorization"));
  if (await overLimit(principal)) {
    return rpcError(429, -32000, "Demasiadas llamadas en un minuto. Espera un momento y vuelve a intentar.", { "Retry-After": "60" });
  }
  const text = await readLimitedBody(request, MAX_BODY_BYTES);
  if (text === null) return rpcError(413, -32600, "La petición es demasiado grande.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return rpcError(400, -32700, "El cuerpo no es JSON válido.");
  }
  const missing = missingScope(principal, body);
  if (missing) return insufficientScopeResponse(missing.scope, missing.id);
  return withMcpPrincipal(principal, () =>
    handler.fetch(new Request(request.url, { method: "POST", headers: request.headers }), { parsedBody: body })
  );
}

export async function POST(request: Request): Promise<Response> {
  return withCors(request, await serve(request));
}

function methodNotAllowed(): Response {
  if (!mcpEnabled()) return mcpDisabledResponse();
  return rpcError(405, -32000, "Method not allowed", { allow: "POST" });
}

export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;

export function OPTIONS(request: Request): Response {
  if (!mcpEnabled()) return mcpDisabledResponse();
  if (!request.headers.get("origin") || !originAllowed(request)) return new Response(null, { status: 403 });
  return withCors(request, new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-methods": "POST",
      "access-control-allow-headers": "authorization, content-type, accept, mcp-protocol-version, mcp-method, mcp-name",
      "access-control-max-age": "600",
    },
  }));
}
