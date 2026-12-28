import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SlotUtc } from "@/lib/time/slots";

/**
 * Lo que la IA le contesta a quien pide cita. El caso que lo motivó: pidieron
 * «mañana a las 3 pm» y se ofrecieron tres horas de hoy.
 */
const TZ = "America/Tijuana";
/** Viernes 25 de diciembre, 17:06 en Tijuana. */
const NOW = new Date("2026-12-26T01:06:00Z");
let busy: SlotUtc[] = [];
let offers: { startUtc: string; label: string }[] = [];
let own: { at: Date; title: string | null }[] = [];

const create = vi.fn();
const move = vi.fn();

vi.mock("@/lib/db", async (original) => {
  const chain: Record<string, unknown> = {};
  for (const key of ["select", "from", "innerJoin", "where", "orderBy"]) chain[key] = () => chain;
  chain.limit = async () => own;
  return { ...(await original<typeof import("@/lib/db")>()), getDb: () => chain };
});
vi.mock("@/server/agenda/settings", async (original) => {
  const actual = await original<typeof import("@/server/agenda/settings")>();
  const day = [{ start: "09:00", end: "18:00" }];
  return {
    ...actual,
    getSettings: async () => ({
      ...actual.DEFAULT_CALENDAR_SETTINGS,
      timezone: TZ,
      weeklyHours: { mon: day, tue: day, wed: day, thu: day, fri: [{ start: "09:00", end: "21:00" }], sat: day },
    }),
  };
});
vi.mock("@/server/agenda/availability", async (original) => {
  const actual = await original<typeof import("@/server/agenda/availability")>();
  const compute = async (_org: string, opts: { settings: never; now: Date; fromISO: string; toISO: string }) =>
    actual.filterFreeSlots(actual.buildCandidateSlots(opts.settings, opts.fromISO, opts.toISO), busy, { now: opts.now, minNoticeHours: 2, timezone: TZ });
  return {
    ...actual,
    computeAvailability: compute,
    findSlot: async (org: string, iso: string, opts: { settings: never; now: Date }) =>
      (await compute(org, { ...opts, fromISO: "2026-12-25", toISO: "2027-12-25" })).find((s) => s.startUtc === iso) ?? null,
  };
});
vi.mock("@/server/agenda/offers", async (original) => ({
  ...(await original<typeof import("@/server/agenda/offers")>()),
  replaceOffers: async (_o: string, _c: string, slots: typeof offers) => { offers = slots; },
}));
vi.mock("@/server/agenda/service", () => {
  class BookingError extends Error {
    constructor(public code: string) { super(code); }
  }
  return { BookingError, createSessionBooking: (i: unknown) => create(i), rescheduleForConversation: (i: unknown) => move(i) };
});

const { agendaContext, bookSlot, offerSlots, safeIntro } = await import("@/server/agenda/agent");
const { BookingError } = await import("@/server/agenda/service");
const { agentActionSchema } = await import("@/server/ai/actions");
const base = { organizationId: "org_1", conversationId: "cv_1", now: NOW };
/** 15:00 del sábado 26 en Tijuana. */
const SAT_15 = "2026-12-26T23:00:00.000Z";

beforeEach(() => {
  busy = []; offers = []; own = [];
  create.mockReset().mockResolvedValue({ meetingLink: null, linkPending: false });
  move.mockReset().mockResolvedValue({ meetingLink: null, linkPending: false });
});

describe("ofrecer", () => {
  it("«mañana a las 3 pm»: contesta por ESE horario y pide el sí", async () => {
    const turn = await offerSlots({ ...base, date: "2026-12-26", time: "15:00", intro: "¡Con gusto!" });
    expect(turn).toEqual({ ok: true, text: "¡Con gusto!\n\nSí tengo lugar mañana sábado 26 de diciembre a las 15:00. ¿Te agendo en ese horario?" });
    expect(offers.map((o) => o.startUtc)).toContain(SAT_15);
  });

  it("ocupado: no lo encima y propone lo más cercano del mismo día", async () => {
    busy = [{ startUtc: SAT_15, endUtc: "2026-12-26T23:30:00.000Z" }];
    const turn = await offerSlots({ ...base, date: "2026-12-26", time: "15:00" });
    expect(turn.ok).toBe(false);
    expect(turn.text).toContain("ya está ocupado");
    expect(turn.text).toMatch(/• 14:00\n• 14:30\n• 15:30/);
    expect(turn.text).not.toContain("hoy");
    expect(offers.map((o) => o.startUtc)).not.toContain(SAT_15);
  });

  it("acepta una fecha lejana, no solo la semana", async () => {
    const turn = await offerSlots({ ...base, date: "2027-03-18", time: "10:30" });
    expect(turn.text).toContain("el jueves 18 de marzo a las 10:30");
    expect(turn.ok).toBe(true);
  });

  it("solo el día: dice todo el rango y cualquier hora de él queda reservable", async () => {
    busy = [{ startUtc: "2026-12-28T20:00:00.000Z", endUtc: "2026-12-28T21:00:00.000Z" }];
    const turn = await offerSlots({ ...base, date: "2026-12-28" });
    expect(turn.text).toContain("Para el lunes 28 de diciembre tengo lugar entre las 09:00 y las 11:30, entre las 13:00 y las 17:30.");
    expect(offers).toHaveLength(16);
  });

  it("día cerrado, fuera de horario y fecha pasada: dice por qué y qué sí hay", async () => {
    const closed = await offerSlots({ ...base, date: "2026-12-27", time: "12:00" });
    expect(closed.text).toContain("No atendemos el domingo 27 de diciembre.");
    expect(closed.text).toContain("el lunes 28 de diciembre: entre las 09:00");
    expect((await offerSlots({ ...base, date: "2026-12-26", time: "22:00" })).text).toContain("fuera del horario de atención");
    expect((await offerSlots({ ...base, date: "2025-12-26" })).text).toContain("Esa fecha ya pasó.");
  });

  it("solo la hora: busca los días en que está libre", async () => {
    const turn = await offerSlots({ ...base, time: "17:00" });
    expect(turn.text).toContain("• mañana sábado 26 de diciembre a las 17:00\n• el lunes 28 de diciembre a las 17:00");
    expect(offers).toHaveLength(3);
  });

  it("sin día ni hora: varios días, y descarta una entrada que los contradiga", async () => {
    const turn = await offerSlots({ ...base, intro: "Elige entre los horarios disponibles para mañana." });
    expect(turn.text.startsWith("Estos son los días más próximos con lugar:\n• hoy viernes 25 de diciembre: entre las 19:30 y las 20:30\n• mañana sábado")).toBe(true);
    expect(safeIntro("Te espero a las 7")).toBeNull();
  });
});

describe("reservar", () => {
  it("la confirmación lleva el día y la hora guardados", async () => {
    const turn = await bookSlot({ ...base, date: "2026-12-26", time: "15:00", title: "Visita Villa del Sol", confirmation: "¡Perfecto!" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ startUtc: SAT_15, requireOffer: true, title: "Visita Villa del Sol" }));
    expect(turn.text).toBe("¡Perfecto!\n\nTu cita quedó agendada para mañana sábado 26 de diciembre a las 15:00.");
  });

  it("si no se había ofrecido, lo revisa y pide el sí en vez de repetir una lista", async () => {
    create.mockRejectedValue(new BookingError("slot_not_offered", ""));
    const turn = await bookSlot({ ...base, date: "2026-12-26", time: "15:00", confirmation: "¡Listo!" });
    expect(turn.ok).toBe(false);
    expect(turn.text).toContain("¿Te agendo en ese horario?");
    expect(turn.text).not.toContain("Listo");
  });

  it("cambiar la cita mueve la que tiene; un segundo «sí» no la duplica", async () => {
    own = [{ at: new Date(SAT_15), title: null }];
    expect((await bookSlot({ ...base, date: "2026-12-26", time: "15:00" })).text).toContain("ya está registrada");
    await bookSlot({ ...base, date: "2026-12-28", time: "10:00", reschedule: true });
    expect(create).not.toHaveBeenCalled();
    expect(move).toHaveBeenCalledOnce();
  });
});

describe("lo que se le entrega al modelo", () => {
  it("el calendario traduce «mañana» y enseña la cita vigente", async () => {
    own = [{ at: new Date(SAT_15), title: "Visita" }];
    const text = await agendaContext("org_1", "cv_1", TZ, NOW);
    expect(text).toContain("mañana sábado, 26 de diciembre = 2026-12-26");
    expect(text).toContain("2026-12-26 15:00 (Visita)");
  });

  it("tolera horas escritas de otra forma y no reserva con una ilegible", () => {
    const schema = agentActionSchema(true);
    expect(schema.parse({ action: "offer_slots", date: "2026-12-26", time: "3 pm" })).toMatchObject({ date: "2026-12-26", time: "15:00" });
    expect(schema.parse({ action: "offer_slots", date: "mañana", time: null })).toMatchObject({ action: "offer_slots" });
    expect(schema.safeParse({ action: "book_slot", date: "2026-02-31", time: "15:00" }).success).toBe(false);
    expect(schema.safeParse({ action: "book_slot", date: "2026-12-26" }).success).toBe(false);
  });
});
