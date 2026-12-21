import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ isInstanceOwner: vi.fn() }));

vi.mock("@/lib/api", () => ({
  apiError: (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status }),
  intParam: (url: URL, name: string, options: { fallback: number; min: number; max: number }) => {
    const value = Number(url.searchParams.get(name));
    return Number.isInteger(value) ? Math.min(options.max, Math.max(options.min, value)) : options.fallback;
  },
  withOwner: (handler: (session: { userId: string }, req: Request) => Promise<Response>) =>
    (req: Request) => handler({ userId: "owner_test" }, req),
}));
vi.mock("@/server/auth/on-signup", () => ({ isInstanceOwner: mocks.isInstanceOwner }));

import { GET } from "@/app/api/admin/performance/route";

beforeEach(() => vi.clearAllMocks());

describe("API privada de rendimiento", () => {
  it("rechaza a un owner que no opera la instancia", async () => {
    mocks.isInstanceOwner.mockResolvedValue(false);
    const response = await GET(new Request("http://local/api/admin/performance"));
    expect(response.status).toBe(403);
  });

  it("solo devuelve métricas al operador de la instancia", async () => {
    mocks.isInstanceOwner.mockResolvedValue(true);
    const response = await GET(new Request("http://local/api/admin/performance?minutes=1"));
    expect(response.status).toBe(200);
    const body = await response.json() as { windowMs: number; process: { rssBytes: number } };
    expect(body.windowMs).toBe(60_000);
    expect(body.process.rssBytes).toBeGreaterThan(0);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
