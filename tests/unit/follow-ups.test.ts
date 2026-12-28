import { describe, expect, it } from "vitest";
import { dueFollowUp, followUpText, followUpsSchema, normalizeFollowUps } from "@/lib/follow-ups";
import { fillText } from "@/lib/notifications/catalog";

const list = [{ enabled: true, text: "Dos", delayMinutes: 60 }, { enabled: true, text: "Tres", delayMinutes: 120 }];
const now = new Date("2026-12-28T18:00:00Z");
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const due = (over: Partial<Parameters<typeof dueFollowUp>[0]>) => dueFollowUp({ list, sent: 0, lastInboundAt: ago(90), lastOutboundAt: ago(61), now, hour: 12, ...over });

describe("segundo y tercer mensaje del asistente", () => {
  it("sale cuando pasa el tiempo elegido desde el mensaje anterior", () => {
    expect(due({})).toBe(0);
    expect(due({ lastOutboundAt: ago(59) })).toBeNull();
    expect(due({ sent: 1, lastOutboundAt: ago(119) })).toBeNull();
    expect(due({ sent: 1, lastOutboundAt: ago(121) })).toBe(1);
    expect(due({ sent: 2, lastOutboundAt: ago(600) })).toBeNull();
  });
  it("nunca fuera de las 24 horas, de noche ni apagado", () => {
    expect(due({ lastInboundAt: ago(24 * 60 - 5) })).toBeNull();
    expect(due({ hour: 22 })).toBeNull();
    expect(due({ hour: 7 })).toBeNull();
    expect(due({ list: [{ ...list[0]!, enabled: false }, list[1]!] })).toBeNull();
  });
  it("las dos esperas caben en un día y el tercero necesita al segundo", () => {
    expect(followUpsSchema.safeParse(list).success).toBe(true);
    expect(followUpsSchema.safeParse([{ ...list[0], delayMinutes: 1000 }, { ...list[1], delayMinutes: 600 }]).success).toBe(false);
    expect(followUpsSchema.safeParse([{ ...list[0], enabled: false }, list[1]]).success).toBe(false);
    expect(normalizeFollowUps([]).map((item) => item.enabled)).toEqual([false, false]);
  });
  it("pone el primer nombre, y sin nombre no deja huecos", () => {
    expect(followUpText("Hola {nombre}, ¿seguimos?", "Ana López")).toBe("Hola Ana, ¿seguimos?");
    expect(followUpText("Hola {nombre}, ¿seguimos?", "5216641112233")).toBe("Hola, ¿seguimos?");
    expect(followUpText("{nombre}, sigo al pendiente", null)).toBe("Sigo al pendiente");
  });
});

describe("texto propio de un aviso", () => {
  it("cambia nombre y detalle por los datos", () => {
    expect(fillText("Compra {nombre}: {detalle}", { label: "Harina", detail: "Quedan 1 kg." })).toBe("Compra Harina: Quedan 1 kg");
    expect(fillText("Falta {nombre} {detalle}", { label: "Harina" })).toBe("Falta Harina");
  });
});
