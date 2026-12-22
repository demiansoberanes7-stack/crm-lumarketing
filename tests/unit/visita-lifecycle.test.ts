import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ getDb: vi.fn(), schema: {} }));
vi.mock("@/server/agenda/availability", () => ({
  findSlot: vi.fn(),
  findSlotClash: vi.fn(),
  lockBookingSlots: vi.fn(),
}));
vi.mock("@/server/agenda/settings", () => ({ getSettings: vi.fn() }));
vi.mock("@/server/agenda/bookings-sync", () => ({ syncBookingEvent: vi.fn() }));
vi.mock("@/server/agenda/service", () => ({
  ensureBookingDelivery: vi.fn(),
  moveBookingMeeting: vi.fn(),
  deleteBookingMeeting: vi.fn(),
}));
vi.mock("@/server/pipeline-inmobiliario/access", () => ({ canAccessLead: vi.fn() }));

import { VISITA_TRANSITIONS, type VisitaStatus } from "@/server/visitas/service";

const everyStatus = Object.keys(VISITA_TRANSITIONS) as VisitaStatus[];

describe("ciclo de vida de visitas", () => {
  it("no permite crear una visita ya completada o cancelada", () => {
    expect(VISITA_TRANSITIONS.completada).toEqual([]);
    expect(VISITA_TRANSITIONS.cancelada).toEqual([]);
    expect(VISITA_TRANSITIONS.rechazada).toEqual([]);
    expect(VISITA_TRANSITIONS.no_se_presento).toEqual([]);
  });

  it("exige aprobar o rechazar antes de iniciar una visita", () => {
    expect(VISITA_TRANSITIONS.pendiente).not.toContain("en_curso");
    expect(VISITA_TRANSITIONS.tentativa).not.toContain("completada");
    expect(VISITA_TRANSITIONS.aprobada).toContain("en_curso");
  });

  it("sólo una visita en curso puede completarse", () => {
    expect(VISITA_TRANSITIONS.en_curso).toEqual(["completada"]);
    expect(VISITA_TRANSITIONS.pendiente).not.toContain("completada");
  });

  it("reprogramar exige pasar por un estado activo y volver a pendiente", () => {
    expect(VISITA_TRANSITIONS.pendiente).not.toContain("reprogramada");
    expect(VISITA_TRANSITIONS.aprobada).toContain("reprogramada");
    expect(VISITA_TRANSITIONS.retrasada).toContain("reprogramada");
    expect(VISITA_TRANSITIONS.reprogramada).toEqual(["pendiente", "cancelada"]);
  });

  it("todos los destinos son estados conocidos y ninguno es el mismo estado", () => {
    for (const from of everyStatus) {
      for (const to of VISITA_TRANSITIONS[from]) {
        expect(everyStatus).toContain(to);
        expect(to).not.toBe(from);
      }
    }
  });
});
