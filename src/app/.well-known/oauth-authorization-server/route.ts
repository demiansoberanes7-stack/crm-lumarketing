import { mcpDcrEnabled, mcpDisabledResponse, mcpEnabled, oauthIssuer, advertisedScopes } from "@/server/mcp/oauth";

export const dynamic = "force-dynamic";

export function GET(): Response {
  if (!mcpEnabled()) return mcpDisabledResponse();
  const issuer = oauthIssuer();
  const metadata: Record<string, unknown> = {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    client_id_metadata_document_supported: true,
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    scopes_supported: advertisedScopes(),
  };
  if (mcpDcrEnabled()) {
    metadata.registration_endpoint = `${issuer}/register`;
  }
  return Response.json(metadata);
}
