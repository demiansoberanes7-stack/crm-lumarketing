import { mcpResourceUrl, mcpDisabledResponse, mcpEnabled, oauthIssuer, advertisedScopes } from "@/server/mcp/oauth";

export const dynamic = "force-dynamic";

export function GET(): Response {
  if (!mcpEnabled()) return mcpDisabledResponse();
  return Response.json({
    resource: mcpResourceUrl(),
    authorization_servers: [oauthIssuer()],
    bearer_methods_supported: ["header"],
    scopes_supported: advertisedScopes(),
  });
}
