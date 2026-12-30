import { clientIsAllowed, exchangeAuthorizationCode, exchangeRefreshToken, mcpDisabledResponse, mcpEnabled, mcpResourceUrl } from "@/server/mcp/oauth";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (!mcpEnabled()) return mcpDisabledResponse();
  const form = await request.formData().catch(() => null);
  const field = (name: string) => String(form?.get(name) ?? "");
  const clientId = field("client_id");
  const refuse = (error: string) => Response.json({ error }, { status: 400, headers: { "cache-control": "no-store" } });

  const resource = field("resource");
  if (resource && resource !== mcpResourceUrl()) return refuse("invalid_target");
  if (!["authorization_code", "refresh_token"].includes(field("grant_type"))) return refuse("unsupported_grant_type");
  if (!(await clientIsAllowed(clientId))) return refuse("invalid_client");
  const result = field("grant_type") === "refresh_token"
    ? await exchangeRefreshToken({ refreshToken: field("refresh_token"), clientId })
    : await exchangeAuthorizationCode({
        code: field("code"),
        clientId,
        redirectUri: field("redirect_uri"),
        codeVerifier: field("code_verifier"),
      });
  if (!result) return refuse("invalid_grant");

  return Response.json({
    access_token: result.accessToken,
    refresh_token: result.refreshToken,
    token_type: "Bearer",
    expires_in: result.expiresIn,
    scope: result.scopes.join(" "),
  }, { headers: { "cache-control": "no-store" } });
}
