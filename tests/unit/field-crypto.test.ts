import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  getEnv: () => ({ ENCRYPTION_KEY: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=" }),
}));

import { decryptField, encryptField, maskIdentifier } from "@/lib/field-crypto";

describe("cifrado de campos fiscales", () => {
  it("cifra y descifra conservando el valor normalizado", () => {
    const value = encryptField("  XEXX060114HNLLRR09 ");
    expect(value).not.toBeNull();
    expect(decryptField(value)).toBe("XEXX060114HNLLRR09");
  });

  it("no cifra valores vacíos", () => {
    expect(encryptField(null)).toBeNull();
    expect(encryptField(undefined)).toBeNull();
    expect(encryptField("   ")).toBeNull();
  });

  it("enmascara conservando los últimos cuatro caracteres", () => {
    expect(maskIdentifier("XEXX060114HNLLRR09")).toBe("***RR09");
    expect(maskIdentifier("ABCD")).toBe("****");
    expect(maskIdentifier(null)).toBeNull();
  });
});
