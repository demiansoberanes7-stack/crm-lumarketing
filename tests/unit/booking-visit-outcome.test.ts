import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  recordVisitOutcome: vi.fn(),
  agendaEnabled: vi.fn(() => true),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    withAuth: (handler: (session: unknown, ...args: unknown[]) => Promise<Response>) =>
      (...args: unknown[]) => handler({ userId: "u_1", organizationId: "org_1", role: "owner" }, ...args),
  };
});

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: mocks.agendaEnabled,
  agendaDisabledResponse: () => Response.json({ error: "disabled" }, { status: 404 }),
}));

vi.mock("@/server/agenda/service", () => ({
  BookingError: class BookingError extends Error {},
  cancelBooking: vi.fn(),
  markBookingStatus: vi.fn(),
  recordVisitOutcome: mocks.recordVisitOutcome,
  rescheduleBooking: vi.fn(),
  retryMeetingLink: vi.fn(),
  updateBooking: vi.fn(),
}));

import { PATCH } from "@/app/api/bookings/[id]/route";

describe("PATCH /api/bookings/[id] visit outcome", () => {
  beforeEach(() => vi.clearAllMocks());

  it("persiste el resultado de una visita con el tenant de la sesión", async () => {
    const response = await PATCH(new Request("http://local/api/bookings/bk_1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "visit_outcome", outcome: "oferta" }),
    }), { params: Promise.resolve({ id: "bk_1" }) });

    expect(response.status).toBe(200);
    expect(mocks.recordVisitOutcome).toHaveBeenCalledWith({
      organizationId: "org_1",
      bookingId: "bk_1",
      outcome: "oferta",
    });
  });

  it("rechaza outcomes fuera del catálogo antes de tocar el servicio", async () => {
    const response = await PATCH(new Request("http://local/api/bookings/bk_1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "visit_outcome", outcome: "quizas" }),
    }), { params: Promise.resolve({ id: "bk_1" }) });

    expect(response.status).toBe(422);
    expect(mocks.recordVisitOutcome).not.toHaveBeenCalled();
  });
});
