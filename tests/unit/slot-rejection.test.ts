import { describe, expect, it } from "vitest";
import { slotRejectionMessage } from "@/server/agenda/availability";
import type { CalendarSettings } from "@/server/agenda/settings";

const settings: CalendarSettings = {
  weeklyHours: {
    mon: [{ start: "08:00", end: "20:00" }],
    tue: [{ start: "08:00", end: "20:00" }],
    wed: [{ start: "08:00", end: "20:00" }],
    thu: [{ start: "08:00", end: "20:00" }],
    fri: [{ start: "08:00", end: "20:00" }],
  },
  slotMinutes: 30,
  bufferMinutes: 0,
  minNoticeHours: 2,
  maxDaysAhead: 7,
  timezone: "America/Mexico_City",
  connector: "enlace-fijo",
  meetingLink: null,
};

const now = new Date("2026-12-01T17:00:00.000Z"); // 11:00 CDMX

describe("motivo de un horario rechazado", () => {
  it("explica cuándo la fecha cae fuera de la ventana de reserva", () => {
    // 17 dic = 16 días después del 1 dic; el default permite solo 7.
    const reason = slotRejectionMessage({
      settings,
      whenISO: "2026-12-17T19:54:00.000Z", // 13:54 CDMX
      durationMinutes: 30,
      now,
    });
    expect(reason).toContain("7 días en adelante");
  });

  it("explica cuándo no hay anticipación suficiente", () => {
    const reason = slotRejectionMessage({
      settings,
      whenISO: "2026-12-01T18:30:00.000Z", // 12:30 CDMX, a 1.5 h
      durationMinutes: 30,
      now,
    });
    expect(reason).toContain("2 horas de anticipación");
  });

  it("explica cuándo cae fuera del horario de atención", () => {
    const reason = slotRejectionMessage({
      settings,
      whenISO: "2026-12-03T05:00:00.000Z", // 23:00 CDMX del día anterior
      durationMinutes: 30,
      now,
    });
    expect(reason).toContain("fuera del horario de atención");
  });

  it("devuelve null cuando el motivo es solape con otra cita", () => {
    const reason = slotRejectionMessage({
      settings,
      whenISO: "2026-12-03T19:54:00.000Z", // 13:54 CDMX, jueves, válido
      durationMinutes: 30,
      now,
    });
    expect(reason).toBeNull();
  });
});
