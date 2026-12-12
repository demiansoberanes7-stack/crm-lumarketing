import { beforeEach, describe, expect, it, vi } from "vitest";

const envMock = vi.hoisted(() => ({
  enabled: false,
  config: {
    TRANSCRIPTION_PROVIDER: "self-hosted" as "cloud" | "self-hosted",
    TRANSCRIPTION_BASE_URL: "http://localhost:8000/v1",
    TRANSCRIPTION_MODEL: "whisper-1",
    TRANSCRIPTION_API_KEY: undefined as string | undefined,
  },
}));

vi.mock("@/lib/env", () => ({
  isTranscriptionEnabled: () => envMock.enabled,
  getEnv: () => envMock.config,
}));

import { MAX_TRANSCRIPTION_BYTES, transcribeAudio } from "@/server/ai/transcribe";

describe("adaptador B4 de transcripción", () => {
  beforeEach(() => {
    envMock.enabled = false;
    envMock.config.TRANSCRIPTION_PROVIDER = "self-hosted";
    envMock.config.TRANSCRIPTION_API_KEY = undefined;
    vi.restoreAllMocks();
  });

  it("está apagado por defecto y no llama al proveedor", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await transcribeAudio({ data: Buffer.from("audio"), mimeType: "audio/ogg" });
    expect(result).toMatchObject({ ok: false, status: "disabled" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rechaza audio que no es ogg/opus o supera 16 MiB", async () => {
    envMock.enabled = true;
    expect(await transcribeAudio({ data: Buffer.from("audio"), mimeType: "audio/mpeg" })).toMatchObject({ status: "unsupported" });
    expect(await transcribeAudio({ data: Buffer.alloc(MAX_TRANSCRIPTION_BYTES + 1), mimeType: "audio/ogg" })).toMatchObject({ status: "too_large" });
  });

  it("envía multipart al endpoint self-hosted y devuelve solo el texto", async () => {
    envMock.enabled = true;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ text: "  transcrito  " }));
    const result = await transcribeAudio({ data: Buffer.from("audio"), mimeType: "audio/ogg", fileName: "nota.ogg" });
    expect(result).toEqual({ ok: true, text: "transcrito" });
    expect(fetch).toHaveBeenCalledWith(
      "http://localhost:8000/v1/audio/transcriptions",
      expect.objectContaining({ method: "POST", body: expect.any(FormData), headers: undefined })
    );
  });

  it("no intenta cloud sin credencial", async () => {
    envMock.enabled = true;
    envMock.config.TRANSCRIPTION_PROVIDER = "cloud";
    expect(await transcribeAudio({ data: Buffer.from("audio"), mimeType: "audio/opus" })).toMatchObject({ status: "not_configured" });
  });

  it("no filtra la credencial en errores del proveedor", async () => {
    envMock.enabled = true;
    envMock.config.TRANSCRIPTION_PROVIDER = "cloud";
    const secret = "super-secret-token";
    envMock.config.TRANSCRIPTION_API_KEY = secret;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("provider detail", { status: 500 }));
    const result = await transcribeAudio({ data: Buffer.from("audio"), mimeType: "audio/opus" });
    expect(result).toEqual({ ok: false, status: "provider_error", detail: "El proveedor respondió HTTP 500" });
    expect(JSON.stringify(result)).not.toContain(secret);
  });
});
