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

import { interpretTranscription, MAX_TRANSCRIPTION_BYTES, transcribeAudio } from "@/server/ai/transcribe";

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

  it("rechaza lo que no es audio o supera 25 MiB", async () => {
    envMock.enabled = true;
    expect(await transcribeAudio({ data: Buffer.from("audio"), mimeType: "text/html" })).toMatchObject({ status: "unsupported" });
    expect(await transcribeAudio({ data: Buffer.alloc(MAX_TRANSCRIPTION_BYTES + 1), mimeType: "audio/ogg" })).toMatchObject({ status: "too_large" });
  });

  it("envía multipart al endpoint self-hosted y devuelve solo el texto", async () => {
    envMock.enabled = true;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ text: "  transcrito  " }));
    const result = await transcribeAudio({ data: Buffer.from("audio"), mimeType: "audio/ogg", fileName: "nota.ogg" });
    expect(result).toMatchObject({ ok: true, text: "transcrito", confidence: null, uncertain: false });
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
    expect(result).toEqual({ ok: false, status: "provider_error", detail: "El proveedor respondió HTTP 500", retryable: true });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it("usa el formato real del archivo, no el declarado por la red social", async () => {
    envMock.enabled = true;
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ text: "hola" }));
    const m4a = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypM4A ")]);
    await transcribeAudio({ data: m4a, mimeType: "video/mp4" });
    const file = (spy.mock.calls[0]![1]!.body as FormData).get("file") as File;
    expect([file.name, file.type]).toEqual(["nota.m4a", "audio/mp4"]);
  });

  it("si el modelo no conoce verbose_json acepta el texto sin métricas", async () => {
    envMock.enabled = true;
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("no", { status: 400 }))
      .mockResolvedValueOnce(Response.json({ text: "hola" }));
    expect(await transcribeAudio({ data: Buffer.from("audio"), mimeType: "audio/ogg" })).toMatchObject({ ok: true, text: "hola" });
    expect((spy.mock.calls[1]![1]!.body as FormData).has("response_format")).toBe(false);
  });

  it("distingue límite agotado, clave rechazada y archivo inválido", async () => {
    envMock.enabled = true;
    const audio = { data: Buffer.from("audio"), mimeType: "audio/ogg" };
    const spy = vi.spyOn(globalThis, "fetch");
    spy.mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "7" } }));
    expect(await transcribeAudio(audio)).toMatchObject({ status: "rate_limited", retryable: true, retryAfterMs: 7000 });
    spy.mockResolvedValueOnce(new Response("", { status: 401 }));
    expect(await transcribeAudio(audio)).toMatchObject({ status: "unauthorized", retryable: false });
    spy.mockResolvedValueOnce(new Response("", { status: 422 }));
    expect(await transcribeAudio(audio)).toMatchObject({ status: "unsupported", retryable: false });
  });
});

describe("lectura de la calidad de una transcripción", () => {
  const segment = (over: object) => ({ start: 0, end: 4, avg_logprob: -0.2, no_speech_prob: 0.01, compression_ratio: 1.2, ...over });

  it("una nota clara no se marca como dudosa", () => {
    const result = interpretTranscription({ text: "Busco casa en Mérida", language: "spanish", duration: 4, segments: [segment({})] });
    expect(result).toMatchObject({ ok: true, uncertain: false, noSpeech: false, language: "spanish", durationSeconds: 4 });
    expect(result.ok && result.confidence).toBeCloseTo(0.82, 2);
  });

  it("baja confianza o repeticiones piden confirmar", () => {
    expect(interpretTranscription({ text: "algo", segments: [segment({ avg_logprob: -1.1 })] })).toMatchObject({ uncertain: true });
    expect(interpretTranscription({ text: "sí sí sí sí", segments: [segment({ compression_ratio: 3 })] })).toMatchObject({ uncertain: true });
  });

  it("el silencio y las frases que el modelo inventa no se vuelven texto", () => {
    for (const text of ["", " . ", "Gracias por ver el video.", "Subtítulos realizados por la comunidad de Amara.org"]) {
      expect(interpretTranscription({ text })).toMatchObject({ ok: true, noSpeech: true, text: "" });
    }
    expect(interpretTranscription({ text: "mmm", segments: [segment({ avg_logprob: -1.4, no_speech_prob: 0.9 })] })).toMatchObject({ noSpeech: true });
    expect(interpretTranscription({ text: "Gracias por ver mi mensaje, ¿sigue la casa?" })).toMatchObject({ noSpeech: false });
  });

  it("una respuesta sin forma reconocible es un fallo reintentable", () => {
    for (const body of [null, [], { text: 3 }, "hola"]) {
      expect(interpretTranscription(body)).toMatchObject({ ok: false, retryable: true });
    }
  });
});
