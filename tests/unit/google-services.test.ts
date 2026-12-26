import { describe, expect, it, vi } from "vitest";
import { classifyGoogleError, isRetryable, missingScopes, scopesFor } from "@/lib/google-services";

vi.mock("@/lib/db", async () => ({ schema: await vi.importActual("@/lib/db/schema"), getDb: () => ({}) }));
const { readIdentity } = await import("@/server/google/oauth");
const token = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
const good = { iss: "https://accounts.google.com", aud: "app", exp: Date.now() / 1000 + 60, sub: "1", email: "Ana@E2E.test", email_verified: true };

describe("servicios de Google", () => {
  it("pide solo los permisos de lo que se usa", () => {
    expect(scopesFor(["analytics"])).toEqual(["openid", "email", "https://www.googleapis.com/auth/analytics.readonly"]);
    expect(scopesFor(["analytics", "search-console", "analytics"])).toHaveLength(4);
    expect(scopesFor(["search-console"]).join()).not.toMatch(/gmail|drive|calendar|analytics/);
  });
  it("no supone que Google concedió lo pedido", () => {
    expect(missingScopes("openid email", "analytics")).toHaveLength(1);
    expect(missingScopes(scopesFor(["analytics"]).join(" "), "analytics")).toEqual([]);
  });
  it("distingue cada fallo y solo reintenta el pasajero", () => {
    const cases = [
      [400, { error: "invalid_grant" }, "needs_reauth"], [401, { error: "invalid_client" }, "config"], [401, null, "needs_reauth"],
      [403, { error: { status: "PERMISSION_DENIED", details: [{ reason: "SERVICE_DISABLED" }] } }, "api_disabled"],
      [403, { error: { status: "PERMISSION_DENIED", details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] } }, "scope"],
      [403, { error: { errors: [{ reason: "accessNotConfigured" }] } }, "api_disabled"], [403, { error: { errors: [{ reason: "quotaExceeded" }] } }, "quota"],
      [403, { error: { status: "PERMISSION_DENIED" } }, "forbidden"], [429, null, "quota"], [404, null, "not_found"], [503, null, "temporary"],
    ] as const;
    for (const [status, body, failure] of cases) expect(classifyGoogleError(status, body as never), `${status} ${JSON.stringify(body)}`).toBe(failure);
    expect(cases.filter(([, , failure]) => isRetryable(failure)).map(([status]) => status)).toEqual([503]);
  });
  it("la identidad sale del comprobante de Google y se revisa completa", () => {
    expect(readIdentity(token(good), "app")).toEqual({ sub: "1", email: "ana@e2e.test" });
    for (const change of [{ aud: "otra" }, { iss: "https://malo.test" }, { exp: 1 }, { email_verified: false }, { sub: "" }]) expect(readIdentity(token({ ...good, ...change }), "app"), JSON.stringify(change)).toBeNull();
    for (const broken of [undefined, "", "x", "a.b.c"]) expect(readIdentity(broken, "app")).toBeNull();
  });
});
