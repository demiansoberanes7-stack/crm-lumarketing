import { afterEach, describe, expect, it, vi } from "vitest";

const env = { OPENROUTER_BASE_URL: "https://api.groq.com/openai" };
vi.mock("@/lib/env", () => ({ getEnv: () => env }));
vi.mock("@/lib/ai", () => ({ resolveAiConfig: async () => ({ token: "clave-del-agente" }) }));
vi.mock("@/server/ai/usage", () => ({ recordAiUsage: vi.fn() }));

import sharp from "sharp";
import { editPhoto, photosReady } from "@/server/photo-ai";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); env.OPENROUTER_BASE_URL = "https://api.groq.com/openai"; });
const photo = () => sharp({ create: { width: 60, height: 80, channels: 3, background: "#884422" } }).jpeg().toBuffer();

describe("de qué cuenta salen las fotos", () => {
  it("Groq no edita fotos: se avisa y no se manda nada", async () => {
    const call = vi.fn();
    vi.stubGlobal("fetch", call);
    expect(await photosReady("org")).toBe(false);
    expect(await editPhoto("org", await photo(), ["luz"], new AbortController().signal)).toMatchObject({ error: expect.stringContaining("OpenRouter") });
    expect(call).not.toHaveBeenCalled();
  });
  it("la clave propia va a OpenRouter aunque el agente use Groq", async () => {
    vi.stubEnv("PHOTO_AI_API_KEY", "clave-de-fotos");
    const call = vi.fn(async (..._args: [string, RequestInit]) => Response.json({ data: [{ b64_json: (await photo()).toString("base64") }] }));
    vi.stubGlobal("fetch", call);
    expect(await photosReady("org")).toBe(true);
    expect(await editPhoto("org", await photo(), ["luz"], new AbortController().signal)).toHaveProperty("image");
    const [url, init] = call.mock.calls[0]!;
    expect(url).toBe("https://openrouter.ai/api/v1/images");
    expect(init.headers).toMatchObject({ authorization: "Bearer clave-de-fotos" });
    expect(JSON.parse(init.body as string)).toMatchObject({ model: "krea/k3-edit", provider: { zdr: true, data_collection: "deny" } });
  });
  it("si el agente ya usa OpenRouter, sirve su clave", async () => {
    env.OPENROUTER_BASE_URL = "https://openrouter.ai/api";
    expect(await photosReady("org")).toBe(true);
  });
});
