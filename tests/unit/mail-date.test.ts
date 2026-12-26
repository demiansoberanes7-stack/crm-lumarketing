import { describe, expect, it } from "vitest";
import { mailDate } from "@/server/email/service";

const now = new Date("2026-12-26T20:00:00Z");
describe("fecha de un correo recibido", () => {
  it("usa la que trae el correo", () => expect(mailDate("2026-12-01T10:00:00Z", now)?.toISOString()).toBe("2026-12-01T10:00:00.000Z"));
  it("no acepta una futura", () => expect(mailDate("2099-01-01T00:00:00Z", now)).toBe(now));
  it("sin fecha útil devuelve null", () => { for (const value of [null, undefined, "", "x", new Date(0)]) expect(mailDate(value, now)).toBeNull(); });
});
