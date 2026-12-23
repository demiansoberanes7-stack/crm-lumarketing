import { beforeEach, describe, expect, it } from "vitest";
import { accountHash, AUTH_RATE_LIMIT, authRateLimitKey, checkRateLimit, resetRateLimit } from "@/lib/rate-limit";

describe("rate limit por IP (FR-062: 10 / 10 min → 429)", () => {
  beforeEach(() => resetRateLimit());

  it("permite hasta el máximo y bloquea el siguiente", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < AUTH_RATE_LIMIT.max; i++) {
      expect(
        checkRateLimit("login:1.2.3.4", AUTH_RATE_LIMIT, t0 + i).allowed
      ).toBe(true);
    }
    expect(
      checkRateLimit("login:1.2.3.4", AUTH_RATE_LIMIT, t0 + 100).allowed
    ).toBe(false);
  });

  it("la ventana desliza: pasados 10 minutos vuelve a permitir", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < AUTH_RATE_LIMIT.max; i++) {
      checkRateLimit("k", AUTH_RATE_LIMIT, t0 + i);
    }
    expect(checkRateLimit("k", AUTH_RATE_LIMIT, t0 + 1000).allowed).toBe(false);
    expect(
      checkRateLimit("k", AUTH_RATE_LIMIT, t0 + AUTH_RATE_LIMIT.windowMs + 500)
        .allowed
    ).toBe(true);
  });

  it("claves distintas (IPs) no se afectan entre sí", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < AUTH_RATE_LIMIT.max; i++) {
      checkRateLimit("login:1.1.1.1", AUTH_RATE_LIMIT, t0 + i);
    }
    expect(
      checkRateLimit("login:1.1.1.1", AUTH_RATE_LIMIT, t0 + 100).allowed
    ).toBe(false);
    expect(
      checkRateLimit("login:2.2.2.2", AUTH_RATE_LIMIT, t0 + 100).allowed
    ).toBe(true);
  });
});

describe("a quién se le cuentan los intentos de login", () => {
  const login = (email: unknown, ip = "unknown") => authRateLimitKey("/sign-in/email", ip, email);

  it("sin IP fiable, los fallos de una cuenta no bloquean a las demás", () => {
    expect(login("ana@negocio.test")).not.toBe(login("beto@negocio.test"));
    expect(login("ana@negocio.test")).toBe(login(" Ana@Negocio.test "));
    expect(login("ana@negocio.test")).not.toContain("ana@negocio.test");
  });

  it("con IP fiable cuenta por IP, y sin correo legible no se salta el límite", () => {
    expect(login("ana@negocio.test", "1.2.3.4")).toBe(login("beto@negocio.test", "1.2.3.4"));
    expect(login(undefined)).toBe("/sign-in/email:unknown");
  });

  it("fallar con el correo de otro no bloquea el navegador donde ya entró", () => {
    const device = (email: string) => `${accountHash(email)}.abc`;
    const known = authRateLimitKey("/sign-in/email", "unknown", "ana@x.test", device("ana@x.test"));
    expect(known).not.toBe(login("ana@x.test"));
    // La cookie de una cuenta no sirve para probar contraseñas de otra.
    expect(authRateLimitKey("/sign-in/email", "unknown", "ana@x.test", device("beto@x.test"))).toBe(login("ana@x.test"));
  });

  it("el registro conserva el límite común", () => {
    expect(authRateLimitKey("/sign-up/email", "unknown", "a@x.test")).toBe(authRateLimitKey("/sign-up/email", "unknown", "b@x.test"));
  });
});
