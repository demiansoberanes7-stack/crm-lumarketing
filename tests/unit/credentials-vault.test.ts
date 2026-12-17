import { beforeAll, describe, expect, it } from "vitest";

beforeAll(() => {
  process.env.APP_BASE_URL = "http://localhost:3000";
  process.env.DATABASE_URL = "postgres://test:test@localhost/test";
  process.env.BETTER_AUTH_SECRET = "secret-de-test-suficiente";
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  process.env.META_WEBHOOK_VERIFY_TOKEN = "verify-token-test";
});

describe("servicio de credenciales (vault)", () => {
  it("sella y abre un secreto sin dejar el texto en el ciphertext", async () => {
    const { sealSecretValue, openSecretValue } = await import("@/lib/credentials/vault");
    const sealed = sealSecretValue("sk-token-super-secreto");
    expect(sealed.cipher).not.toContain("super");
    expect(openSecretValue(sealed)).toBe("sk-token-super-secreto");
  });

  it("openSecretOrNull devuelve null ante valores ilegibles o manipulados", async () => {
    const { openSecretOrNull, sealSecretValue } = await import("@/lib/credentials/vault");
    const sealed = sealSecretValue("dato");
    expect(openSecretOrNull(null)).toBeNull();
    expect(openSecretOrNull(undefined)).toBeNull();
    expect(openSecretOrNull({ cipher: "", iv: "", tag: "" })).toBeNull();
    expect(
      openSecretOrNull({ ...sealed, tag: Buffer.alloc(16, 1).toString("base64") })
    ).toBeNull();
  });

  it("las credenciales JSON hacen roundtrip y degradan a vacío si no abren", async () => {
    const { openCredentialsJson, sealCredentialsJson } = await import("@/lib/credentials/vault");
    const sealed = sealCredentialsJson({ accessToken: "abc", customerId: "123" });
    expect(openCredentialsJson(sealed, () => ({}))).toEqual({
      accessToken: "abc",
      customerId: "123",
    });
    expect(
      openCredentialsJson(
        { ...sealed, tag: Buffer.alloc(16, 2).toString("base64") },
        () => ({})
      )
    ).toEqual({});
    expect(JSON.stringify(sealed)).not.toContain("abc\".");
  });

  it("el resumen público enmascara sin revelar el valor", async () => {
    const { maskSecret, publicSecretSummary, secretLast4 } =
      await import("@/lib/credentials/vault");
    expect(secretLast4("EAAG-token-1234")).toBe("1234");
    expect(secretLast4(null)).toBe("");
    expect(maskSecret("sk-abcd1234")).toBe("••••1234");
    expect(maskSecret(null)).toBeNull();
    const summary = publicSecretSummary("sk-abcd1234");
    expect(summary).toEqual({ configured: true, masked: "••••1234", last4: "1234" });
    expect(JSON.stringify(summary)).not.toContain("abcd");
    expect(publicSecretSummary(null)).toEqual({
      configured: false,
      masked: null,
      last4: "",
    });
  });
});
