import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CAPABILITIES, CAPABILITY_KEYS, capability, effectiveLevel, levelChangeSchema, levelsFor } from "@/lib/assistant/capabilities";
import { ACTIONS } from "@/server/assistant/actions";
import { toProposal } from "@/server/assistant/execute";
import { getLevels } from "@/server/assistant/settings";

afterEach(() => vi.unstubAllEnvs());

describe("niveles de la IA de Inicio", () => {
  it("escribir a clientes, cotizar y ganar nunca se hacen sin permiso", () => {
    for (const key of ["mensajes", "cotizaciones", "cerrar_oportunidad"] as const) {
      expect(effectiveLevel(key, "sola")).toBe("propone");
      expect(levelsFor(key)).toEqual(["apagada", "propone"]);
      expect(levelChangeSchema.safeParse({ capability: key, level: "sola" }).success).toBe(false);
    }
  });

  it("lo que nace encendido respeta su tope y un valor raro no lo sube", () => {
    for (const key of CAPABILITY_KEYS) {
      expect(levelsFor(key)).toContain(CAPABILITIES[key].initial);
      expect(effectiveLevel(key, null)).toBe(CAPABILITIES[key].initial);
      expect(effectiveLevel(key, "todo")).toBe(CAPABILITIES[key].initial);
      expect(effectiveLevel(key, "apagada")).toBe("apagada");
    }
  });

  it("no acepta funciones inventadas ni las del prototipo de un objeto", () => {
    for (const name of ["borrar_todo", "constructor", "toString"]) {
      expect(levelChangeSchema.safeParse({ capability: name, level: "apagada" }).success).toBe(false);
    }
    expect(levelChangeSchema.safeParse({ capability: "tareas", level: "apagada" }).success).toBe(true);
  });

  it("con la función apagada en la instancia no consulta la base y todo sigue como antes", async () => {
    vi.stubEnv("FUNCIONES_NUEVAS", "");
    expect(new Set(Object.values(await getLevels("org")))).toEqual(new Set(["sola"]));
  });

  it("lo que llega a un cliente tiene límite diario", () => {
    expect(capability("mensajes").dailyLimit).toBeGreaterThan(0);
    expect(capability("cotizaciones").dailyLimit).toBeGreaterThan(0);
  });
});

describe("propuestas", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  const row = { id: "asa_1", capability: "mensajes", summary: "Mensaje", status: "propuesta", result: null, updatedAt: now, expiresAt: new Date(now.getTime() + 1) };

  it("vence sola y una que se quedó a medias no parece hecha", () => {
    expect(toProposal(row, now).status).toBe("propuesta");
    expect(toProposal({ ...row, expiresAt: now }, now).status).toBe("vencida");
    expect(toProposal({ ...row, status: "ejecutando" }, now).status).toBe("ejecutando");
    expect(toProposal({ ...row, status: "ejecutando" }, new Date(now.getTime() + 11 * 60_000))).toMatchObject({ status: "fallida", result: expect.stringContaining("Revisa") });
  });

  it("rechaza datos incompletos o de más de la cuenta", () => {
    expect(ACTIONS.enviar_mensaje.args.safeParse({ contactId: "ct_1" }).success).toBe(false);
    expect(ACTIONS.crear_cotizacion.args.safeParse({ contactId: "ct_1", productId: "p_1", cantidad: 1000, precio: 1 }).success).toBe(false);
  });
});

describe("una sola puerta", () => {
  it("Inicio no llama por su cuenta a los servicios que cambian datos", () => {
    const source = readFileSync(new URL("../../src/server/inicio/commands.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/server\/(contacts|inbox\/send|leads\/stage-history|catalog\/send|quotes\/service|projects\/tasks)"/);
    expect(source).not.toMatch(/\.(insert|update|delete)\(/);
  });

  it("las acciones solo se importan desde el ejecutor", () => {
    const folder = new URL("../../src/", import.meta.url);
    const users = readdirSync(folder, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && /assistant\/actions"|from "\.\/actions"/.test(readFileSync(new URL(file, folder), "utf8")) && file.includes("assistant"));
    expect(users).toEqual(["server/assistant/execute.ts"]);
  });
});
