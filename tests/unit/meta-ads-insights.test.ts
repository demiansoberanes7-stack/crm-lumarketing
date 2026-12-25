import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    META_GRAPH_BASE_URL: "https://graph.facebook.com",
    META_GRAPH_API_VERSION: "v25.0",
  }),
}));

import { countConversations, countResults, fetchMetaCampaignInsights } from "@/server/ads/meta-insights";
import { describeSyncError } from "@/server/ads/sync-status";

const CREDENTIALS = { accessToken: "token-secreto", adAccountId: "123" };

/** Responde a /insights con `reply`; /campaigns siempre vacío. */
function stubGraph(reply: (url: URL) => Response): URL[] {
  const calls: URL[] = [];
  vi.stubGlobal("fetch", async (input: URL) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/campaigns")) return Response.json({ data: [] });
    calls.push(url);
    return reply(url);
  });
  return calls;
}

const rejects = (field: string) =>
  Response.json({ error: { code: 100, message: `(#100) ${field} is not valid for fields param.` } }, { status: 400 });

afterEach(() => vi.unstubAllGlobals());

describe("fetchMetaCampaignInsights", () => {
  it("no pide los campos que Meta no reconoce", async () => {
    const calls = stubGraph(() => Response.json({ data: [] }));
    await fetchMetaCampaignInsights(CREDENTIALS);
    const fields = calls[0]!.searchParams.get("fields")!.split(",");
    for (const gone of ["video_views", "thruplay_actions", "average_watch_time", "unique_video_3_sec_watched_actions"]) {
      expect(fields).not.toContain(gone);
    }
  });

  it("junta todas las páginas sin poner el token en la URL", async () => {
    const calls = stubGraph((url) => {
      const page = Number(url.searchParams.get("after") ?? 0);
      return Response.json({
        data: [{ campaign_id: `c${page}`, spend: "10.50", account_currency: "USD" }],
        paging: { cursors: { after: String(page + 1) }, ...(page < 2 ? { next: "https://graph.facebook.com/x?access_token=token-secreto" } : {}) },
      });
    });
    const result = await fetchMetaCampaignInsights(CREDENTIALS);
    expect(result.ok && result.campaigns.map((c) => [c.campaignExternalId, c.spendCents, c.currency])).toEqual([
      ["c0", 1050, "USD"], ["c1", 1050, "USD"], ["c2", 1050, "USD"],
    ]);
    expect(calls.map(String).join()).not.toContain("token-secreto");
  });

  it("quita solo el campo opcional rechazado y conserva lo demás", async () => {
    const calls = stubGraph((url) =>
      url.searchParams.get("fields")!.split(",").includes("unique_clicks")
        ? rejects("unique_clicks")
        : Response.json({ data: [{ campaign_id: "c", spend: "1" }] })
    );
    expect((await fetchMetaCampaignInsights(CREDENTIALS)).ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.searchParams.get("fields")).toContain("video_thruplay_watched_actions");
  });

  it("termina con error si Meta sigue rechazando la consulta", async () => {
    const calls = stubGraph(() => rejects("spend"));
    expect((await fetchMetaCampaignInsights(CREDENTIALS)).ok).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it("si falla una página no entrega un gasto a medias", async () => {
    stubGraph((url) =>
      url.searchParams.has("after")
        ? new Response("caído", { status: 500 })
        : Response.json({ data: [{ campaign_id: "c", spend: "1" }], paging: { next: "x", cursors: { after: "1" } } })
    );
    expect((await fetchMetaCampaignInsights(CREDENTIALS)).ok).toBe(false);
  });
});

describe("conteo de acciones", () => {
  it("no cuenta dos veces el mismo lead y separa las conversaciones", () => {
    const actions = [
      { action_type: "lead", value: "2" },
      { action_type: "onsite_conversion.lead_grouped", value: "2" },
      { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "9" },
      { action_type: "offsite_conversion.fb_pixel_purchase", value: "1" },
    ];
    expect(countResults(actions)).toBe(3);
    expect(countConversations(actions)).toBe(9);
    expect(countConversations(null)).toBe(0);
  });
});

describe("describeSyncError", () => {
  it("explica el error y nunca muestra el token", () => {
    const detail = (code: number, message: string) => JSON.stringify({ error: { code, message } });
    expect(describeSyncError(detail(190, "Malformed access token token-secreto"), "token-secreto")).toMatch(/no es válido/);
    const other = describeSyncError(detail(1, "Falla con token-secreto"), "token-secreto");
    expect(other).toContain("Falla con");
    expect(other).not.toContain("token-secreto");
  });
});
