import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  getIntegrationAdapter,
  hasCapability,
  isIntegrationProvider,
  isMarketingIntegrationProvider,
} from "@/lib/integrations/registry";
import {
  fetchWithRetry,
  isUrlAllowed,
  signHmacSha256,
} from "@/lib/integrations/outbound";

describe("registro de integraciones", () => {
  it("reconoce proveedores y capacidades declaradas", () => {
    expect(isIntegrationProvider("meta_ads")).toBe(true);
    expect(isIntegrationProvider("fantasma")).toBe(false);
    expect(isMarketingIntegrationProvider("automation_rules")).toBe(false);
    expect(getIntegrationAdapter("ga4").requiredCredentials).toContain("propertyId");
    expect(hasCapability("google_ads", "ads.write")).toBe(true);
    expect(hasCapability("ga4", "ads.write")).toBe(false);
  });
});

describe("servicio de salida unificado", () => {
  it("firma HMAC-SHA256 igual que Node", async () => {
    const expected = createHmac("sha256", "secreto").update("cuerpo").digest("hex");
    expect(await signHmacSha256("cuerpo", "secreto")).toBe(expected);
  });

  it("la allowlist rechaza credenciales, fragmentos y hosts privados", () => {
    expect(isUrlAllowed("https://ejemplo.mx/webhook")).toBe(true);
    expect(isUrlAllowed("http://ejemplo.mx")).toBe(false);
    expect(isUrlAllowed("http://localhost:3000/hook", { allowHttp: true })).toBe(false);
    expect(isUrlAllowed("http://localhost:3000/hook", { allowHttp: true, trustedHosts: ["localhost"] })).toBe(true);
    expect(isUrlAllowed("https://user:pass@ejemplo.mx")).toBe(false);
    expect(isUrlAllowed("https://169.254.169.254/latest")).toBe(false);
  });

  it("reintenta y reporta attempts sin espera cuando se acotan los delays", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response("no", { status: 500 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const result = await fetchWithRetry({
      url: "https://ejemplo.mx/hook",
      body: "{}",
      headers: {},
      maxRetries: 1,
      delaysMs: [0],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: true, status: 200, attempts: 2, error: null });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
