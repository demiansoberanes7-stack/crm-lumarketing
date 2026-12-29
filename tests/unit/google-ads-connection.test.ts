import { afterEach, describe, expect, it, vi } from "vitest";
import { testGoogleAdsConnection } from "@/server/integrations/test-connection";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const CREDS = {
  customerId: "123-456-7890",
  clientId: "client-id-abc",
  clientSecret: "client-secret-xyz",
};

describe("testGoogleAdsConnection con refresh token (OAuth real)", () => {
  const google = (answer: () => Response) => {
    const fetchMock = vi.fn().mockImplementation(async (input: string | URL) =>
      String(input).includes("oauth2.googleapis.com/token") ? Response.json({ access_token: "access-token-123", expires_in: 3599 }) : answer());
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };
  const failure = (code: Record<string, string>, status: number) => Response.json([{ error: { code: status, message: "x", details: [{ errors: [{ errorCode: code, message: "x" }] }] } }], { status });

  it("lee la cuenta indicada con la versión vigente y sin developer token", async () => {
    const fetchMock = google(() => Response.json([{ results: [{ customer: { descriptiveName: "Mi cuenta", currencyCode: "MXN" } }] }]));
    const result = await testGoogleAdsConnection({ ...CREDS, refreshToken: "1//0g-refresh" });
    expect(result).toEqual({ status: "connected", message: "Cuenta leída: Mi cuenta, en MXN." });
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe("https://googleads.googleapis.com/v26/customers/1234567890/googleAds:searchStream");
    expect(init.headers).toEqual({ authorization: "Bearer access-token-123", "login-customer-id": "1234567890", "content-type": "application/json" });
  });

  it("no dice «conectado» si Google responde sin datos de la cuenta", async () => {
    google(() => Response.json([]));
    expect((await testGoogleAdsConnection({ ...CREDS, refreshToken: "r" })).status).toBe("error");
  });

  it.each([
    [{ authorizationError: "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION" }, 403, "Explorer"],
    [{ authorizationError: "USER_PERMISSION_DENIED" }, 403, "Customer ID"],
    [{ requestError: "UNSUPPORTED_VERSION" }, 400, "apagó la versión"],
  ])("explica qué hacer con %o", async (code, status, text) => {
    google(() => failure(code as Record<string, string>, status));
    const result = await testGoogleAdsConnection({ ...CREDS, refreshToken: "r" });
    expect(result.status).toBe("error");
    expect(result.message).toContain(text);
  });

  it("invalid_grant del refresh token se explica como acceso revocado", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({ error: "invalid_grant" }, { status: 400 })
    ));
    const result = await testGoogleAdsConnection({ ...CREDS, refreshToken: "revocado" });
    expect(result.status).toBe("error");
    expect(result.message).toContain("invalid_grant");
    expect(result.message).toContain("revocó");
  });

  it("sin refresh token conserva el sondeo legado (saved)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({ error: "invalid_grant" }, { status: 400 })
    ));
    const result = await testGoogleAdsConnection(CREDS);
    expect(result.status).toBe("saved");
  });

  it("rechaza Customer ID que no sean 10 dígitos", async () => {
    const result = await testGoogleAdsConnection({ ...CREDS, customerId: "no-numero" });
    expect(result.status).toBe("error");
    expect(result.message).toContain("10 dígitos");
  });
});
