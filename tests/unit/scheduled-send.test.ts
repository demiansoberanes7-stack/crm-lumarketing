import { describe, expect, it } from "vitest";
import { isPersonalSend, sendDeadline, sendsOnTime } from "@/lib/scheduled-send";
import { classifyBroadcastConversation } from "@/server/broadcasts/audience";

const HOUR = 3_600_000;
const inbound = new Date("2026-12-24T20:00:00.000Z");
const after = (hours: number) => new Date(inbound.getTime() + hours * HOUR);

describe("mensaje programado a una persona", () => {
  it("solo un contacto elegido cuenta como envío personal", () => {
    expect(isPersonalSend({ contactIds: ["ct_1"] })).toBe(true);
    expect(isPersonalSend({ contactIds: ["ct_1", "ct_2"] })).toBe(false);
    expect(isPersonalSend({ stageId: "st_1" })).toBe(false);
    expect(isPersonalSend(null)).toBe(false);
  });

  it("Instagram y Messenger salen a su hora hasta 7 días después del último mensaje", () => {
    for (const channel of ["instagram", "messenger"] as const) {
      expect(sendsOnTime(channel, inbound, after(90))).toBe(true);
      expect(sendsOnTime(channel, inbound, after(7 * 24 + 1))).toBe(false);
      expect(sendsOnTime(channel, null, after(1))).toBe(false);
      expect(sendDeadline(channel, inbound)).toEqual(after(7 * 24));
    }
  });

  it("WhatsApp y TikTok conservan su plazo; WAHA no tiene", () => {
    expect(sendsOnTime("whatsapp", inbound, after(23))).toBe(true);
    expect(sendsOnTime("whatsapp", inbound, after(25))).toBe(false);
    expect(sendsOnTime("whatsapp", inbound, after(25), "waha")).toBe(true);
    expect(sendsOnTime("tiktok", inbound, after(47))).toBe(true);
    expect(sendsOnTime("tiktok", inbound, after(49))).toBe(false);
  });

  it("la misma conversación espera en una campaña y sale en un envío personal", () => {
    const chat = { id: "cv_1", channel: "messenger", isTest: false, lastInboundAt: inbound };
    const options = { channel: "messenger" as const, provider: "meta" as const };
    expect(classifyBroadcastConversation(chat, options, after(90)).status).toBe("waiting_window");
    expect(classifyBroadcastConversation(chat, { ...options, personal: true }, after(90)).status).toBe("queued");
  });
});
