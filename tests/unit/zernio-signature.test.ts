import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Zernio firma con UN secreto por llave y su endpoint reparte varios canales:
 * si el CRM y Zernio no quedan con la misma clave, los mensajes reales se
 * rechazan con 401. Estas pruebas cuidan que nunca queden a medias.
 */
type Cred = { organizationId: string; source: string; accountRef: string; token: string; webhookSecret: string | null };
const h = vi.hoisted(() => ({
  messenger: [] as Cred[],
  instagram: [] as Cred[],
  endpoints: [] as { id: string; url: string; events: string[]; isActive: boolean }[],
  /** Lo que ve cada llave, si no es la lista común. */
  byToken: {} as Record<string, { id: string; url: string; events: string[]; isActive: boolean }[] | Error>,
  fetch: vi.fn(),
  rejected: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
}));
const adopt = (rows: Cred[]) => async (input: { organizationId: string; token: string; webhookSecret: string | null }) => {
  for (const row of rows) if (row.organizationId === input.organizationId) Object.assign(row, { token: input.token, webhookSecret: input.webhookSecret });
};
const save = (rows: Cred[]) => async (org: string, secret: string) => {
  for (const row of rows) if (row.organizationId === org) row.webhookSecret = secret;
};

vi.mock("@/lib/env", () => ({
  getEnv: () => ({ APP_BASE_URL: "https://crm.test", META_WEBHOOK_VERIFY_TOKEN: "tok" }),
}));
vi.mock("@/server/channels/enabled", () => ({ isChannelEnabled: () => true }));
vi.mock("@/server/messenger/credentials", () => ({
  listAllMessengerCredentials: async () => h.messenger,
  saveMessengerCredentials: (input: never) => adopt(h.messenger)(input),
  markMessengerReconnectRequired: h.rejected,
  setMessengerWebhookSecret: (org: string, secret: string) => save(h.messenger)(org, secret),
}));
vi.mock("@/server/instagram/credentials", () => ({
  listAllInstagramCredentials: async () => h.instagram,
  saveInstagramCredentials: (input: never) => adopt(h.instagram)(input),
  markInstagramReconnectRequired: h.rejected,
  setInstagramWebhookSecret: (org: string, secret: string) => save(h.instagram)(org, secret),
}));
vi.mock("@/server/tiktok/credentials", () => ({
  listAllTikTokCredentials: async () => [],
  setTikTokWebhookSecret: vi.fn(),
  saveTikTokCredentials: vi.fn(),
  markTikTokReconnectRequired: vi.fn(),
}));
vi.mock("@/server/zernio", () => ({ zernioFetch: h.fetch }));
vi.mock("@/server/zernio/delivery", async (original) => ({
  ...(await original<typeof import("@/server/zernio/delivery")>()),
  listZernioWebhooks: async (token: string) => {
    const own = h.byToken[token] ?? h.endpoints;
    if (own instanceof Error) throw own;
    return own;
  },
  updateZernioWebhook: h.update,
  createZernioWebhook: h.create,
}));

import { MetaApiError } from "@/lib/meta/client";
import { activateZernioSignature, secretForZernioKey } from "@/server/zernio/signature";

const cred = (organizationId: string, token: string, webhookSecret: string | null = null): Cred => ({
  organizationId, source: "zernio", accountRef: "acc", token, webhookSecret,
});
const endpoint = (id: string, path: string) => ({
  id, url: `https://crm.test/api/webhooks/${path}/tok`, events: ["message.received"], isActive: true,
});

beforeEach(() => {
  h.messenger = [cred("org_1", "k1")];
  h.instagram = [cred("org_1", "k1")];
  h.endpoints = [endpoint("w1", "messenger")];
  h.byToken = {};
  h.fetch.mockReset().mockResolvedValue({ accounts: [] });
  h.rejected.mockReset();
  h.update.mockReset().mockResolvedValue({});
  h.create.mockReset().mockResolvedValue({});
});

describe("activateZernioSignature", () => {
  it("pone la misma clave en Zernio y en todos los canales de esa llave", async () => {
    h.messenger.push(cred("org_2", "k1"), cred("org_3", "otra"));
    h.byToken.otra = [];
    await activateZernioSignature("org_1");
    const secret = h.update.mock.calls[0]![1].secret;
    expect(secret).toHaveLength(64);
    expect(h.messenger.map((c) => c.webhookSecret)).toEqual([secret, secret, null]);
    expect(h.instagram[0]!.webhookSecret).toBe(secret);
  });

  it("si Zernio falla, el CRM no guarda nada", async () => {
    h.update.mockRejectedValue(new Error("caído"));
    await expect(activateZernioSignature("org_1")).rejects.toThrow();
    expect(h.messenger[0]!.webhookSecret).toBeNull();
  });

  it("si falla a la mitad, devuelve la clave anterior al endpoint ya cambiado", async () => {
    h.messenger = [cred("org_1", "k1", "vieja")];
    h.instagram = [cred("org_1", "k1", "vieja")];
    h.endpoints = [endpoint("w1", "messenger"), endpoint("w2", "ig")];
    h.update.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("caído")).mockResolvedValue({});
    await expect(activateZernioSignature("org_1")).rejects.toThrow();
    expect(h.update.mock.calls.at(-1)![1]).toMatchObject({ webhookId: "w1", secret: "vieja" });
    expect(h.messenger[0]!.webhookSecret).toBe("vieja");
  });

  it("no toca un endpoint ajeno: crea el propio", async () => {
    h.endpoints = [{ ...endpoint("x", "messenger"), url: "https://otro.test/hook" }];
    await activateZernioSignature("org_1");
    expect(h.update).not.toHaveBeenCalled();
    expect(h.create).toHaveBeenCalledOnce();
  });

  it("un canal nuevo con la misma llave hereda la clave en uso", async () => {
    h.messenger = [cred("org_1", "k1", "en-uso")];
    expect(await secretForZernioKey("k1")).toBe("en-uso");
    expect(await secretForZernioKey("k2")).toBeNull();
  });

  describe("una llave revocada", () => {
    beforeEach(() => {
      h.messenger = [cred("org_1", "viva", "en-uso")];
      h.instagram = [cred("org_1", "muerta-9999")];
      h.byToken["muerta-9999"] = new MetaApiError("Invalid API key", { status: 401 });
    });

    it("dice qué canal es y no toca la firma de los demás", async () => {
      const result = await activateZernioSignature("org_1");
      expect(result).toEqual({ channels: ["messenger"], rejected: [{ channel: "instagram", tokenLast4: "9999" }] });
      expect(h.rejected).toHaveBeenCalledWith("org_1");
      expect(h.update).not.toHaveBeenCalled();
      expect(h.messenger[0]!.webhookSecret).toBe("en-uso");
    });

    it("se cambia por otra llave del mismo negocio que sí maneja la cuenta", async () => {
      h.fetch.mockResolvedValue({ accounts: [{ _id: "acc" }] });
      const result = await activateZernioSignature("org_1");
      expect(result.rejected).toEqual([]);
      expect(h.instagram[0]).toMatchObject({ token: "viva", webhookSecret: "en-uso" });
    });

    it("nunca toma la llave de otro negocio", async () => {
      h.fetch.mockResolvedValue({ accounts: [{ _id: "acc" }] });
      h.messenger = [cred("org_2", "viva", "en-uso")];
      const result = await activateZernioSignature("org_1");
      expect(result.rejected).toHaveLength(1);
      expect(h.instagram[0]!.token).toBe("muerta-9999");
    });
  });

  it("dos llaves con el mismo endpoint quedan con la misma clave", async () => {
    h.messenger = [cred("org_1", "k1", "vieja")];
    h.instagram = [cred("org_1", "k2")];
    await activateZernioSignature("org_1");
    const secret = h.update.mock.calls[0]![1].secret;
    expect([h.messenger[0]!.webhookSecret, h.instagram[0]!.webhookSecret]).toEqual([secret, secret]);
  });

  it("si no se puede saber quién comparte el endpoint, no cambia nada", async () => {
    h.instagram = [cred("org_1", "k2", "x")];
    h.byToken.k2 = new Error("caído");
    await expect(activateZernioSignature("org_1")).rejects.toThrow("caído");
    expect(h.update).not.toHaveBeenCalled();
  });
});
