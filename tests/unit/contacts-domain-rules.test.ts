import { describe, expect, it } from "vitest";
import {
  normalizeContactMedium,
  normalizeContactPhoneForSave,
  normalizeDraftCompletionPhone,
  pipelineForContact,
  validateContactName,
} from "@/modules/contacts/public";

describe("reglas de dominio de contactos", () => {
  it("nombre: obligatorio salvo borrador", () => {
    expect(validateContactName("  ", false)).toMatchObject({
      ok: false,
      code: "name",
      message: "Captura el nombre del cliente.",
    });
    expect(validateContactName("  ", true)).toEqual({ ok: true, name: "" });
    expect(validateContactName(" Ana ", false)).toEqual({ ok: true, name: "Ana" });
  });

  it("medio: normaliza, rechaza inválido fuera de borrador y lo descarta en borrador", () => {
    expect(normalizeContactMedium("llamada", "x", false)).toEqual({
      ok: true,
      medium: "llamada",
      mediumDetail: null,
    });
    expect(normalizeContactMedium("red_social", "instagram", false)).toEqual({
      ok: true,
      medium: "red_social",
      mediumDetail: "instagram",
    });
    expect(normalizeContactMedium("red_social", null, false)).toMatchObject({
      ok: false,
      code: "medium",
    });
    expect(normalizeContactMedium("red_social", null, true)).toEqual({
      ok: true,
      medium: null,
      mediumDetail: null,
    });
  });

  it("teléfono de alta: exige dígitos fuera de borrador y normaliza la identidad", () => {
    expect(normalizeContactPhoneForSave("52 155 1234 5678", false)).toEqual({
      ok: true,
      phoneDigits: "5215512345678",
      phone: "525512345678",
    });
    expect(normalizeContactPhoneForSave("123", false)).toMatchObject({
      ok: false,
      code: "phone",
    });
    expect(normalizeContactPhoneForSave("123", true)).toEqual({
      ok: true,
      phoneDigits: "123",
      phone: "123",
    });
    expect(normalizeContactPhoneForSave(undefined, true)).toEqual({
      ok: true,
      phoneDigits: "",
      phone: null,
    });
  });

  it("teléfono al completar borrador usa su propio mensaje", () => {
    expect(normalizeDraftCompletionPhone("")).toMatchObject({
      ok: false,
      code: "phone",
      message: "Captura un teléfono con código de país para completar el borrador.",
    });
    expect(normalizeDraftCompletionPhone("5215512345678")).toEqual({
      ok: true,
      phoneDigits: "5215512345678",
      phone: "525512345678",
    });
  });

  it("la cartera depende del estado comercial", () => {
    expect(pipelineForContact(true)).toBe("clientes");
    expect(pipelineForContact(false)).toBe("prospectos");
  });
});
