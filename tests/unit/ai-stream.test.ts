import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getEnv: vi.fn(),
  isAiConfigured: vi.fn(),
  resolveAiToken: vi.fn(),
  getAiDbToken: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/lib/env", () => ({
  getEnv: mocks.getEnv,
  isAiConfigured: mocks.isAiConfigured,
  resolveAiToken: mocks.resolveAiToken,
}));
vi.mock("@/server/ai/credentials", () => ({ getAiDbToken: mocks.getAiDbToken }));
vi.stubGlobal("fetch", mocks.fetch);

import { chatTextStream } from "@/lib/ai";

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  }), { status: 200, headers: { "content-type": "text/event-stream" } });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getEnv.mockReturnValue({
    OPENROUTER_BASE_URL: "https://provider.test/api",
    OPENROUTER_MODEL: "test-model",
  });
  mocks.isAiConfigured.mockReturnValue(true);
  mocks.resolveAiToken.mockReturnValue("test-token");
  mocks.getAiDbToken.mockResolvedValue(null);
});

describe("chatTextStream", () => {
  it("emite deltas token por token y acumula la respuesta final", async () => {
    mocks.fetch.mockResolvedValue(sseResponse([
      'data: {"choices":[{"delta":{"content":"Hola"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":" mundo"}}]}\n\ndata: [DONE]\n\n',
    ]));

    const result = await chatTextStream(
      [{ role: "user", content: "Hola" }],
      { organizationId: "", timeoutMs: 5_000 }
    );
    const emitted: string[] = [];
    for await (const token of result.deltas) emitted.push(token);
    expect(emitted).toEqual(["Hola", " mundo"]);
    expect(await result.finished).toBe("Hola mundo");
    const body = JSON.parse((mocks.fetch.mock.calls[0]?.[1] as RequestInit).body as string) as { stream: boolean };
    expect(body.stream).toBe(true);
  });

  it("informa error sin clave configurada", async () => {
    mocks.isAiConfigured.mockReturnValue(false);
    await expect(chatTextStream([{ role: "user", content: "x" }], { organizationId: "" }))
      .rejects.toThrow("not_configured");
  });
});
