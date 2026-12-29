import { beforeEach, describe, expect, it, vi } from "vitest";
import { FAILURES_TO_OPEN, OPEN_MS, amendOutcome, isDown, mayRead, noteOutcome, outcomeOf, outcomeOfError, providerSnapshot, resetProviderHealth } from "@/server/providers/health";
import { withDiagnosticCorrelation } from "@/server/diagnostics/context";
import { ProviderUnavailableError, providerFetch } from "@/server/providers/fetch";

beforeEach(() => { resetProviderHealth(); vi.unstubAllGlobals(); });
const fail = (times: number, at = 1_000) => { for (let i = 0; i < times; i++) noteOutcome("zoom", "temporary", 20, at + i); };

describe("salud de los proveedores", () => {
  it("distingue los estados que pide la operación", () => {
    const state = () => providerSnapshot("zoom").state;
    expect(state()).toBe("sin_uso");
    noteOutcome("zoom", outcomeOf(200), 10); expect(state()).toBe("disponible");
    noteOutcome("zoom", outcomeOf(401), 10); expect(state()).toBe("credenciales_invalidas");
    noteOutcome("zoom", outcomeOf(429), 10); expect(state()).toBe("limite_alcanzado");
    noteOutcome("zoom", outcomeOf(503), 10); expect(state()).toBe("error_temporal");
    noteOutcome("zoom", outcomeOf(501), 10); expect(state()).toBe("error_permanente");
    noteOutcome("zoom", "incompatible", 10); expect(state()).toBe("incompatible");
    noteOutcome("zoom", outcomeOf(200), 10); expect(state()).toBe("degradado");
  });

  it("un 4xx normal es una respuesta, no una caída", () => {
    for (let i = 0; i < 20; i++) noteOutcome("zoom", outcomeOf(404), 10);
    expect(isDown("zoom")).toBe(false);
    expect(providerSnapshot("zoom").state).toBe("disponible");
  });

  it("corta tras cinco fallas seguidas, deja pasar un sondeo y se recupera", () => {
    fail(FAILURES_TO_OPEN - 1);
    expect(mayRead("zoom", 2_000)).toBe(true);
    fail(1, 2_000);
    expect(mayRead("zoom", 2_100)).toBe(false);
    expect(providerSnapshot("zoom").state).toBe("desconectado");
    const later = 2_000 + OPEN_MS;
    expect(mayRead("zoom", later)).toBe(true);
    // Solo un sondeo a la vez.
    expect(mayRead("zoom", later)).toBe(false);
    noteOutcome("zoom", "ok", 10, later + 50);
    expect(mayRead("zoom", later + 60)).toBe(true);
    expect(providerSnapshot("zoom").downSince).toBeNull();
  });

  it("fallas sueltas y separadas no abren el corte", () => {
    for (let i = 0; i < 10; i++) noteOutcome("zoom", "timeout", 10, i * 10 * 60_000);
    expect(isDown("zoom", 90 * 60_000 + 1)).toBe(false);
  });

  it("la caída de un proveedor no toca a los demás", () => {
    fail(FAILURES_TO_OPEN, Date.now());
    expect(isDown("zoom")).toBe(true);
    expect(mayRead("google_calendar")).toBe(true);
  });

  it("clasifica los errores de red y corrige lo que dice el cuerpo", () => {
    expect(outcomeOfError(new DOMException("x", "TimeoutError"))).toBe("timeout");
    expect(outcomeOfError(new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } }))).toBe("permanent");
    expect(outcomeOfError(new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }))).toBe("network");
    noteOutcome("meta", outcomeOf(400), 10);
    amendOutcome("meta", "auth");
    expect(providerSnapshot("meta").state).toBe("credenciales_invalidas");
  });
});

describe("providerFetch", () => {
  it("con el corte abierto detiene lecturas de fondo, nunca envíos ni lo que pide una persona", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    for (let i = 0; i < FAILURES_TO_OPEN; i++) await providerFetch("zernio", "http://z.test/a");
    await expect(providerFetch("zernio", "http://z.test/a")).rejects.toBeInstanceOf(ProviderUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(FAILURES_TO_OPEN);
    await providerFetch("zernio", "http://z.test/enviar", { method: "POST" });
    await providerFetch("zernio", "http://z.test/a", {}, { probe: true });
    await withDiagnosticCorrelation(() => providerFetch("zernio", "http://z.test/a"), "c", "usr_1");
    expect(fetchMock).toHaveBeenCalledTimes(FAILURES_TO_OPEN + 3);
  });

  it("pone tiempo límite aunque quien llama lo olvide y conserva el error original", async () => {
    const boom = new TypeError("fetch failed");
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => { throw boom; });
    vi.stubGlobal("fetch", fetchMock);
    await expect(providerFetch("zoom", "http://z.test")).rejects.toBe(boom);
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("no repite por su cuenta: un envío sale una sola vez", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    await providerFetch("meta", "http://m.test/messages", { method: "POST" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
