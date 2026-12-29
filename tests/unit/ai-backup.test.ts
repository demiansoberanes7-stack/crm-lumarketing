import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const state = vi.hoisted(() => ({ row: null as { credentials: Record<string, unknown> } | null, failRead: false }));
vi.mock("@/server/ai/credentials", () => ({ getAiDbToken: async () => "clave-principal" }));
vi.mock("@/server/ai/usage", () => ({ recordAiUsage: async () => undefined }));
vi.mock("@/server/integrations", () => ({
  getIntegration: async () => { if (state.failRead) throw new Error("bd caída"); return state.row; },
  saveIntegration: async () => undefined, deleteIntegration: async () => undefined,
}));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ OPENROUTER_BASE_URL: "http://principal.test", OPENROUTER_MODEL: "modelo-a" }),
  isAiConfigured: () => true, resolveAiToken: () => "clave-principal",
}));

import { chatJson, chatTextStream } from "@/lib/ai";
import { aiBackupSummary, verifyAiBackup } from "@/server/ai/backup";
import { noteOutcome, resetProviderHealth } from "@/server/providers/health";

const schema = z.object({ ok: z.boolean() });
const good = () => Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
const ask = (opts = {}) => chatJson(schema, [{ role: "user", content: "hola" }], { organizationId: "org_1", ...opts });
/** Contesta según el servidor y anota a quién se le preguntó. */
function servers(main: () => Response, spare: () => Response = good) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const isMain = url.startsWith("http://principal.test");
    asked.push(isMain ? "principal" : "respaldo");
    const token = (init.headers as Record<string, string>).Authorization;
    expect(token).toBe(isMain ? "Bearer clave-principal" : "Bearer clave-respaldo");
    return isMain ? main() : spare();
  }));
  return asked;
}

beforeEach(() => {
  resetProviderHealth();
  state.failRead = false;
  state.row = { credentials: { provider: "groq", token: "clave-respaldo", model: "modelo-b", enabled: true, primary: false } };
});

describe("IA de respaldo", () => {
  it("si el principal contesta, el respaldo no se entera", async () => {
    const asked = servers(good);
    expect((await ask()).ok).toBe(true);
    expect(asked).toEqual(["principal"]);
  });

  it.each([[429, "límite"], [401, "clave vencida"], [402, "sin saldo"]])("HTTP %i (%s): cambia sin esperar", async (status) => {
    const asked = servers(() => new Response("no", { status }));
    expect((await ask()).ok).toBe(true);
    expect(asked).toEqual(["principal", "respaldo"]);
  });

  it("con el principal caído contesta el respaldo y, abierto el corte, ya ni lo intenta", async () => {
    for (let i = 0; i < 5; i++) noteOutcome("ai", "network", 5);
    const asked = servers(() => new Response(null, { status: 503 }));
    expect((await ask()).ok).toBe(true);
    expect(asked).toEqual(["respaldo"]);
  });

  it("si es el principal elegido, contesta primero; y si falla, vuelve al otro", async () => {
    state.row!.credentials.primary = true;
    const asked = servers(good, () => new Response(null, { status: 500 }));
    expect((await ask()).ok).toBe(true);
    expect(asked).toEqual(["respaldo", "respaldo", "principal"]);
  });

  it("desactivado, sin configurar o con la base caída, todo sigue como antes", async () => {
    for (const prepare of [() => { state.row!.credentials.enabled = false; }, () => { state.row = null; }, () => { state.failRead = true; }]) {
      prepare();
      const asked = servers(good);
      expect((await ask()).ok).toBe(true);
      expect(asked).toEqual(["principal"]);
    }
  });

  it("el juez del Laboratorio y las llamadas con modelo propio no cambian de proveedor", async () => {
    const asked = servers(() => new Response("no", { status: 400 }));
    expect((await ask({ model: "modelo-fijo", quick: true })).ok).toBe(false);
    expect(asked).toEqual(["principal"]);
  });

  it("el texto en vivo cambia antes de la primera letra", async () => {
    const asked = servers(() => new Response("no", { status: 503 }), () => new Response('data: {"choices":[{"delta":{"content":"hola"}}]}\n\ndata: [DONE]\n\n'));
    const { deltas, finished } = await chatTextStream([{ role: "user", content: "x" }], { organizationId: "org_1" });
    const got: string[] = [];
    for await (const delta of deltas) got.push(delta);
    expect(got).toEqual(["hola"]);
    expect(await finished).toBe("hola");
    expect(asked).toEqual(["principal", "respaldo"]);
  });

  it("la clave completa nunca sale en el resumen", async () => {
    const summary = await aiBackupSummary("org_1");
    expect(JSON.stringify(summary)).not.toContain("clave-respaldo");
    expect(summary.last4).toBe("aldo");
  });

  it.each([
    [() => new Response(null, { status: 401 }), "rechazó la clave"],
    [() => new Response(null, { status: 429 }), "límite de uso"],
    [() => new Response(null, { status: 404 }), "no reconoce el modelo"],
    [() => Response.json({ choices: [{ message: { content: "hola" } }] }), "no en el formato"],
  ])("la prueba explica qué está mal (%#)", async (reply, text) => {
    vi.stubGlobal("fetch", vi.fn(async () => reply()));
    const result = await verifyAiBackup({ baseUrl: "http://b.test", token: "t", model: "m" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(text);
  });
});
