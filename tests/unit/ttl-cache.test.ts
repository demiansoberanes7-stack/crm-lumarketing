import { afterEach, describe, expect, it, vi } from "vitest";
import { TtlCache } from "@/lib/ttl-cache";
import { heapGrowthPerHour, performanceAlerts } from "@/server/performance/runtime";

afterEach(() => { vi.useRealTimers(); delete process.env.ALERT_P95_MS; });

describe("TtlCache", () => {
  it("junta lecturas simultáneas, caduca y separa por negocio", async () => {
    vi.useFakeTimers();
    const cache = new TtlCache<string>(1000);
    const read = vi.fn(async () => "a");
    await Promise.all([cache.load("org1:x", read), cache.load("org1:x", read)]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(await cache.load("org2:x", async () => "b")).toBe("b");
    vi.advanceTimersByTime(1001);
    await cache.load("org1:x", read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("lo que se olvida a media lectura no se guarda viejo", async () => {
    const cache = new TtlCache<string>(60_000);
    let finish = (_: string) => {};
    const slow = cache.load("org1:x", () => new Promise<string>((resolve) => { finish = resolve; }));
    cache.forget("org1:");
    finish("viejo");
    await slow;
    expect(await cache.load("org1:x", async () => "nuevo")).toBe("nuevo");
  });

  it("no guarda errores ni pasa de su tope", async () => {
    const cache = new TtlCache<number>(60_000, 3);
    await expect(cache.load("k", async () => { throw new Error("base caída"); })).rejects.toThrow();
    expect(await cache.load("k", async () => 1)).toBe(1);
    for (let i = 0; i < 10; i++) await cache.load(`k${i}`, async () => i);
    expect(cache.size).toBe(3);
  });
});

describe("alertas", () => {
  it("distingue una fuga del vaivén del recolector", () => {
    const sample = (minute: number, mb: number) => ({ at: minute * 60_000, heapUsed: mb * 1024 * 1024 });
    const steady = Array.from({ length: 120 }, (_, i) => sample(i, 100 + (i % 10) * 8));
    const leak = Array.from({ length: 120 }, (_, i) => sample(i, 100 + (i % 10) * 8 + i));
    expect(Math.abs(heapGrowthPerHour(steady)!)).toBeLessThan(1);
    expect(heapGrowthPerHour(leak)!).toBeCloseTo(60, 0);
    expect(heapGrowthPerHour(steady.slice(0, 30))).toBeNull();
  });

  it("usa el límite configurado y no avisa con pocas peticiones", () => {
    const calm = { cpu: 0, loopP99Ms: 20, peakRssBytes: 1, heapGrowthMbPerHour: null, minutes: 5 };
    const input = { requests: 50, p95Ms: 400, errorRate: 0, rssBytes: 1 };
    expect(performanceAlerts(input, calm)).toEqual([]);
    process.env.ALERT_P95_MS = "300";
    expect(performanceAlerts(input, calm).map((item) => item.key)).toEqual(["p95"]);
    expect(performanceAlerts({ ...input, requests: 3 }, calm)).toEqual([]);
  });
});
