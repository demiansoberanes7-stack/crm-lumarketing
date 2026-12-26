import { describe, expect, it } from "vitest";
import { auditField, deviceName } from "@/lib/audit/catalog";
import { diffRows } from "@/server/audit/diff";
import { auditEnabled } from "@/server/audit/flag";
import { teamChanges } from "@/server/audit/record";
import { canClose } from "@/server/audit/sessions";
import { auditTarget, rowLabel } from "@/server/audit/targets";

describe("registro de actividad", () => {
  it("viene apagado", () => { expect(auditEnabled()).toBe(false); });

  it("guarda solo lo que cambió, con el dinero legible", () => {
    expect(diffRows({ name: "Ana", costCents: 1_000, updatedAt: 1 }, { name: "Ana", costCents: 123_456, updatedAt: 2 }))
      .toEqual([{ field: "costCents", from: "10.00", to: "1,234.56" }]);
  });

  it("nunca copia claves y recorta los datos personales", () => {
    expect(diffRows({ accessToken: "a", secretCipher: "a", phone: "6641230001" }, { accessToken: "b", secretCipher: "b", phone: "6641239999" }))
      .toEqual([{ field: "phone", from: "••••0001", to: "••••9999" }]);
  });

  it("dice quién cambió de rol, entró o salió del equipo", () => {
    expect(teamChanges({ Ana: "member", Luis: "admin" }, { Ana: "admin", Eva: "member" })).toEqual([
      { field: "Ana", from: "member", to: "admin" }, { field: "Luis", from: "admin", to: null }, { field: "Eva", from: null, to: "member" },
    ]);
  });

  it("reconoce el registro por su dirección, también el anidado", () => {
    expect(auditTarget("suppliers/s1/services/x9", "o")?.id).toBe("x9");
    expect(auditTarget("quotes/q1/status", "o")?.id).toBe("q1");
    expect(auditTarget("settings/whatsapp", "o")).toBeNull();
    expect(rowLabel({ title: "Cita", name: null })).toBe("Cita");
    expect(auditField("costCents")).toBe("Costo");
  });

  it("nombra el equipo sin adivinar", () => {
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile Safari/604.1")).toBe("iPhone · Safari");
    expect(deviceName(null)).toBe("Equipo desconocido · Navegador desconocido");
  });
});

describe("cerrar sesiones", () => {
  it("un administrador no saca al propietario ni a otro administrador", () => {
    const admin = { userId: "a", role: "admin" };
    expect(canClose(admin, { userId: "o", role: "owner" })).toBe(false);
    expect(canClose(admin, { userId: "b", role: "admin" })).toBe(false);
    expect(canClose(admin, { userId: "m", role: "member" })).toBe(true);
    expect(canClose(admin, admin)).toBe(true);
    expect(canClose({ userId: "m", role: "member" }, { userId: "n", role: "member" })).toBe(false);
  });
});
