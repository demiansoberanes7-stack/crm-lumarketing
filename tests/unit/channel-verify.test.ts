import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (original) => ({ ...(await original<object>()), withOwner: (handler: (session: unknown, req: Request) => unknown) => (req: Request) => handler({ organizationId: "org_1", userId: "u", role: "owner" }, req) }));
vi.mock("@/server/channels/enabled", () => ({ isChannelEnabled: () => true, channelDisabledResponse: () => new Response(null, { status: 404 }) }));
const save = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/server/tiktok/credentials", () => ({ getTikTokCredentialsByOrg: async () => null, saveTikTokCredentials: save, deleteTikTokCredentials: vi.fn(), tokenLast4: () => "" }));
vi.mock("@/server/instagram/credentials", () => ({ getInstagramCredentialsByOrg: async () => null, saveInstagramCredentials: save, deleteInstagramCredentials: vi.fn(), tokenLast4: () => "" }));
vi.mock("@/server/zernio/signature", () => ({ secretForZernioKey: async () => null }));
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: async () => undefined }));

import { PUT as tiktok } from "@/app/api/settings/tiktok/route";
import { PUT as instagram } from "@/app/api/settings/instagram/route";
import { resetProviderHealth } from "@/server/providers/health";

const call = async (put: unknown, body: object) => {
  const res = await (put as (req: Request) => Promise<Response>)(new Request("http://x/api", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
  return { status: res.status, code: ((await res.json()) as { error?: { code: string } }).error?.code };
};
beforeEach(() => { resetProviderHealth(); save.mockClear(); });

describe.each([
  ["TikTok", tiktok, { accountRef: "acc", token: "llave" }],
  ["Instagram", instagram, { source: "zernio", accountRef: "acc", token: "llave" }],
] as const)("conectar %s", (_name, put, body) => {
  it.each([
    [500, 503, "platform_unavailable"],
    [429, 503, "platform_rate_limited"],
    [401, 422, "invalid_token"],
  ])("si la plataforma contesta %i no culpa a la llave de más", async (upstream, status, code) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: upstream })));
    expect(await call(put, body)).toEqual({ status, code });
    expect(save).not.toHaveBeenCalled();
  });

  it("con tiempo límite: una plataforma muda no deja colgada la pantalla", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => { throw new DOMException("tarde", "TimeoutError"); });
    vi.stubGlobal("fetch", fetchMock);
    expect(await call(put, body)).toEqual({ status: 503, code: "platform_unavailable" });
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
