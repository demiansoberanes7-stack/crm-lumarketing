import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendProductToConversation } from "@/server/catalog/send";

/**
 * Compartir un producto desde Inventario también lleva su foto.
 *
 * Es el mismo contrato que la ficha del agente, pero manual: la etiqueta
 * HUMAN_AGENT sí aplica (la pidió el operador), y el adjunto nunca puede hacer
 * fracasar el envío — la ficha ya está en el chat cuando la foto se intenta.
 */

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  select: vi.fn(),
  sendText: vi.fn(),
  sendMediaMessage: vi.fn(),
  galleryFilesForChat: vi.fn(),
}));

let selectQueue: unknown[][] = [];
const journal: string[] = [];

function thenableChain(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "where", "limit"]) chain[method] = vi.fn(() => chain);
  (chain as { then: unknown }).then = (resolve: (value: unknown) => void) =>
    Promise.resolve(rows).then(resolve);
  return chain;
}

vi.mock("@/lib/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/db")>(),
  getDb: mocks.getDb,
}));
vi.mock("@/server/inbox/send", () => ({
  SendError: class SendError extends Error { code = "send_failed"; },
  sendText: mocks.sendText,
  sendMediaMessage: mocks.sendMediaMessage,
}));
vi.mock("@/server/catalog/images", () => ({
  galleryFilesForChat: mocks.galleryFilesForChat,
}));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_BASE_URL: "https://crm.example.test" }) }));

const PRODUCT = {
  id: "cat_1",
  organizationId: "org_1",
  name: "Ramo primavera",
  currency: "MXN",
  price: 35000,
  stock: 5,
  available: true,
  shortDescription: "Rosas y tulipanes",
  longDescription: null,
  caracteristicas: { "Año": "2026", "Material": "Flor natural", Propietario: "Propietario reservado" },
  description: "Entrega el mismo día",
  websiteUrl: "https://tienda.example.test/ramo",
};

const photo = { data: Buffer.from([0x89, 0x50, 0x4e, 0x47]), mimeType: "image/png", fileName: "ramo.png" };

let infoSpy: ReturnType<typeof vi.spyOn>;
let warnSpy: ReturnType<typeof vi.spyOn>;
let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetAllMocks();
  selectQueue = [];
  journal.length = 0;
  mocks.getDb.mockReturnValue({ select: () => thenableChain(selectQueue.shift() ?? []) });
  mocks.select.mockImplementation(() => thenableChain([]));
  mocks.sendText.mockImplementation(async () => {
    journal.push("text");
    return { messageId: "ms_1" };
  });
  mocks.sendMediaMessage.mockImplementation(async () => {
    journal.push("photo");
    return { messageId: "ms_2" };
  });
  mocks.galleryFilesForChat.mockReturnValue([]);
  infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

async function share(channel: string) {
  selectQueue.push([PRODUCT], [{ id: "cv_1", organizationId: "org_1", channel, isTest: false }]);
  return sendProductToConversation("org_1", "cat_1", "cv_1");
}

describe("foto al compartir un producto", () => {
  it("en WhatsApp manda la ficha y su foto, etiquetada como agente humano", async () => {
    const second = { ...photo, fileName: "segunda.png" };
    mocks.galleryFilesForChat.mockReturnValue([photo, second]);

    const result = await share("whatsapp");

    expect(journal).toEqual(["text", "photo", "photo"]);
    const text = mocks.sendText.mock.calls[0]?.[0].text;
    for (const field of [PRODUCT.name, "$350.00", PRODUCT.description, PRODUCT.shortDescription, PRODUCT.websiteUrl]) expect(text).toContain(field);
    expect(mocks.sendMediaMessage.mock.calls.map(([arg]) => arg.file.fileName)).toEqual([photo.fileName, second.fileName]);
    expect(result.messageId).toBe("ms_1");
    expect(mocks.sendMediaMessage).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: "cv_1", organizationId: "org_1", humanAgentTagAllowed: true })
    );
  });

  it("en Instagram manda las fotos como adjuntos y no como enlaces", async () => {
    const first = { ...photo, fileName: "primera.png", publicUrl: "/api/media/public/org_1/catalog/primera.png" };
    const second = { ...photo, fileName: "segunda.png", publicUrl: "/api/media/public/org_1/catalog/segunda.png" };
    mocks.galleryFilesForChat.mockReturnValue([first, second]);

    await share("instagram");

    expect(journal).toEqual(["text", "photo", "photo"]);
    expect(mocks.galleryFilesForChat).toHaveBeenCalledWith("org_1", "cat_1");
    expect(mocks.sendText).toHaveBeenCalledTimes(1);
    expect(mocks.sendText.mock.calls[0]?.[0].text).toContain("Año: 2026");
    expect(mocks.sendText.mock.calls[0]?.[0].text).not.toContain(PRODUCT.websiteUrl);
    expect(mocks.sendText.mock.calls[0]?.[0].text).not.toContain("Propietario reservado");
    expect(mocks.sendMediaMessage.mock.calls.map(([arg]) => arg.publicUrl)).toEqual([
      first.publicUrl,
      second.publicUrl,
    ]);
    expect(mocks.sendMediaMessage.mock.calls.every(([arg]) => arg.humanAgentTagAllowed)).toBe(true);
  });

  it("un canal que la app no conoce tampoco se disfraza de WhatsApp", async () => {
    mocks.galleryFilesForChat.mockReturnValue([photo]);

    await share("email");

    expect(journal).toEqual(["text"]);
    expect(mocks.galleryFilesForChat).not.toHaveBeenCalled();
    expect(infoSpy.mock.calls.map((call: unknown[]) => String(call[0])).join(" ")).toContain(
      "email no admite adjuntos"
    );
  });

  it("un producto sin fotos no deja ningún aviso: es el estado normal", async () => {
    await share("whatsapp");

    expect(journal).toEqual(["text"]);
    const mentions = [infoSpy, warnSpy, errorSpy]
      .flatMap((spy) => spy.mock.calls.map((call: unknown[]) => String(call[0])))
      .filter((line) => line.includes("foto"));
    expect(mentions).toEqual([]);
  });

  it("un archivo perdido se avisa y la ficha sigue considerada enviada", async () => {
    mocks.galleryFilesForChat.mockReturnValue([null]);

    const result = await share("whatsapp");

    expect(journal).toEqual(["text"]);
    expect(result.messageId).toBe("ms_1");
    expect(warnSpy.mock.calls.map((call: unknown[]) => String(call[0])).join(" ")).toContain(
      "ya no está en disco"
    );
  });

  it("si la plataforma rechaza el adjunto, el envío de la ficha no se revierte", async () => {
    mocks.galleryFilesForChat.mockReturnValue([photo]);
    mocks.sendMediaMessage.mockRejectedValue(new Error("Meta 503"));

    const result = await share("whatsapp");

    expect(result.messageId).toBe("ms_1");
    expect(errorSpy).toHaveBeenCalled();
  });
});
