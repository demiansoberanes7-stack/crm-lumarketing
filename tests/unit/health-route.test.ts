import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn(), owner: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb: () => ({ execute: async () => [] }) }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ REQUIRE_META_SIGNATURE: false, META_APP_SECRET: "" }) }));
vi.mock("@/lib/auth/session", () => ({ getSessionOrNull: mocks.session }));
vi.mock("@/server/auth/on-signup", () => ({ isInstanceOwner: mocks.owner }));

import { GET } from "@/app/api/health/route";

const get = async (cookie?: string) =>
  (await GET(new Request("http://crm.test/api/health", { headers: cookie ? { cookie } : {} }))).json();
const SIMPLE = { ok: true, workers: { ok: true, stopped: [] } };

beforeEach(() => {
  mocks.session.mockReset().mockResolvedValue({ userId: "u1" });
  mocks.owner.mockReset().mockResolvedValue(true);
});

describe("/api/health", () => {
  it("sin sesión no dice versión ni configuración, ni consulta la sesión", async () => {
    expect(await get()).toEqual(SIMPLE);
    expect(mocks.session).not.toHaveBeenCalled();
  });
  it("a otra cuenta tampoco", async () => {
    mocks.owner.mockResolvedValue(false);
    expect(await get("better-auth.session_token=x")).toEqual(SIMPLE);
  });
  it("al propietario de la instancia sí", async () => {
    expect(await get("better-auth.session_token=x")).toMatchObject({ ...SIMPLE, version: expect.any(String), metaSignature: false, warning: expect.any(String) });
  });
  it("un fallo de sesión no cambia el aviso de salud", async () => {
    mocks.session.mockRejectedValue(new Error("x"));
    expect(await get("better-auth.session_token=x")).toEqual(SIMPLE);
  });
});
