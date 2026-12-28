import { describe, expect, it } from "vitest";
import { around, dayProgress, describePlan, reminderSchema, reminderState, type ReminderPlan } from "@/lib/reminders";

const TZ = "America/Tijuana";
const plan = (value: Partial<ReminderPlan>): ReminderPlan => ({ repeat: "once", every: 1, startsOn: "2026-01-31", atTime: "09:00", untilTime: null, ...value });
/** Los siguientes `count` avisos, en hora de pared de la zona. */
function upcoming(value: ReminderPlan, from: string, count: number, zone = TZ): string[] {
  const found: string[] = [];
  let at = new Date(from);
  for (let i = 0; i < count; i++) {
    const { next } = around(value, zone, at);
    if (!next) break;
    found.push(new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "short" }).format(next));
    at = next;
  }
  return found;
}

describe("cuándo toca", () => {
  it("el día 31 se ajusta a los meses cortos y regresa al 31", () => {
    expect(upcoming(plan({ repeat: "months" }), "2026-01-01T00:00:00Z", 5)).toEqual(["2026-01-31 09:00", "2026-02-28 09:00", "2026-03-31 09:00", "2026-04-30 09:00", "2026-05-31 09:00"]);
    expect(upcoming(plan({ repeat: "months", every: 12, startsOn: "2028-02-29" }), "2028-01-01T00:00:00Z", 5).at(-1)).toBe("2032-02-29 09:00");
  });
  it("conserva la hora del negocio al cambiar el horario de verano", () => {
    expect(upcoming(plan({ repeat: "days", startsOn: "2026-03-07" }), "2026-03-07T00:00:00Z", 3)).toEqual(["2026-03-07 09:00", "2026-03-08 09:00", "2026-03-09 09:00"]);
    // 2:00 no existe el 8 de marzo: no repite el aviso de las 3:00.
    const hourly = upcoming(plan({ repeat: "hours", startsOn: "2026-03-08", atTime: "00:00" }), "2026-03-08T00:00:00Z", 5);
    expect(new Set(hourly).size).toBe(5);
    expect(hourly.slice(0, 4)).toEqual(["2026-03-08 00:00", "2026-03-08 01:00", "2026-03-08 03:00", "2026-03-08 04:00"]);
  });
  it("por horas respeta el horario del día y cada día empieza a la misma hora", () => {
    const value = plan({ repeat: "hours", every: 4, startsOn: "2026-06-01", untilTime: "18:00" });
    expect(upcoming(value, "2026-06-01T00:00:00Z", 5)).toEqual(["2026-06-01 09:00", "2026-06-01 13:00", "2026-06-01 17:00", "2026-06-02 09:00", "2026-06-02 13:00"]);
    expect(upcoming({ ...value, every: 10, untilTime: null }, "2026-06-01T00:00:00Z", 3)).toEqual(["2026-06-01 09:00", "2026-06-01 19:00", "2026-06-02 05:00"]);
  });
  it("tras una caída larga da una sola vez, la última, y la siguiente", () => {
    const { last, next } = around(plan({ repeat: "hours", startsOn: "2020-01-01", atTime: "00:00" }), "UTC", new Date("2026-06-10T10:20:00Z"));
    expect([last?.toISOString(), next?.toISOString()]).toEqual(["2026-06-10T10:00:00.000Z", "2026-06-10T11:00:00.000Z"]);
  });
  it("una sola vez no vuelve", () => {
    expect(around(plan({}), "UTC", new Date("2026-02-01T00:00:00Z"))).toEqual({ last: new Date("2026-01-31T09:00:00Z"), next: null });
  });
});

describe("captura", () => {
  const issues = (value: object) => { const parsed = reminderSchema.safeParse({ title: "Pagar", ...plan({}), ...value }); return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message); };
  it("explica lo que está mal", () => {
    expect(issues({})).toEqual([]);
    expect(issues({ untilTime: "" })).toEqual([]);
    expect(issues({ repeat: "hours", untilTime: "" })).toEqual([]);
    expect(issues({ title: "  " })).toContain("Escribe qué quieres recordar");
    expect(issues({ startsOn: "2026-02-31" })).toContain("Esa fecha no existe");
    expect(issues({ repeat: "hours", every: 24 })).toContain("Hasta 23 horas");
    expect(issues({ repeat: "hours", untilTime: "08:00" })).toContain("La última hora debe ser después de la primera");
    expect(issues({ repeat: "days", every: 0 })).not.toEqual([]);
  });
  it("se describe en palabras", () => {
    expect(describePlan(plan({ repeat: "hours", every: 2, untilTime: "18:00" }))).toBe("Cada 2 horas, de 09:00 a 18:00");
    expect(describePlan(plan({ repeat: "months" }))).toBe("Cada mes, el día 31 o el último del mes");
  });
});

describe("grupos y avance", () => {
  const now = new Date("2026-06-10T18:00:00Z"); // 11:00 en Tijuana
  const state = (value: object) => reminderState({ repeat: "days", active: true, nextAt: null, pendingAt: null, lastDoneAt: null, ...value }, TZ, now);
  it("separa vencidas, hoy y próximas con el día del negocio", () => {
    expect(state({ pendingAt: new Date("2026-06-10T06:00:00Z") })).toMatchObject({ group: "vencidas", waiting: true }); // 23:00 de ayer
    expect(state({ nextAt: new Date("2026-06-11T05:00:00Z") })).toMatchObject({ group: "hoy", waiting: false }); // 22:00 de hoy
    expect(state({ nextAt: new Date("2026-06-11T16:00:00Z") })).toMatchObject({ group: "proximas" });
    expect(state({ nextAt: new Date("2026-06-10T17:59:00Z") })).toMatchObject({ group: "hoy", waiting: true }); // el aviso aún no sale
    expect(state({ lastDoneAt: now })).toMatchObject({ group: "hechos", at: null, doneToday: true });
    expect(state({ active: false })).toMatchObject({ group: "pausados", at: null });
  });
  it("el avance cuenta lo atendido hoy contra lo que sigue esperando", () => {
    expect(dayProgress([
      { group: "proximas", doneToday: true, waiting: false },
      { group: "vencidas", doneToday: false, waiting: true },
      { group: "hoy", doneToday: false, waiting: false },
      { group: "proximas", doneToday: false, waiting: false },
    ])).toEqual({ done: 1, total: 3 });
  });
});
