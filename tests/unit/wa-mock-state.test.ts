import { beforeEach, describe, expect, it } from "vitest";
import { getWaMockState, nextOutboundWamid, resetWaMockState } from "@/server/dev/wa-mock-state";

describe("secuencia de IDs del mock de WhatsApp", () => {
  beforeEach(() => resetWaMockState());

  it("vaciar el outbox no recicla IDs ya guardados por la app", () => {
    const previous = nextOutboundWamid();
    getWaMockState().outbox.push({
      n: 1,
      phoneNumberId: "PN-TEST",
      to: "5215550000000",
      type: "text",
      body: {},
      at: new Date().toISOString(),
      waMessageId: previous,
    });

    resetWaMockState();
    const next = nextOutboundWamid();

    expect(getWaMockState().outbox).toEqual([]);
    expect(next).not.toBe(previous);
  });
});
