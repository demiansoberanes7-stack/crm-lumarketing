import { describe, expect, it } from "vitest";
import { whatsappLink } from "@/lib/whatsapp-link";

describe("enlace de WhatsApp", () => {
  it("agrega el código de México a un número de 10 dígitos", () => {
    expect(whatsappLink("664 123 4567")).toBe("https://wa.me/526641234567");
  });

  it("respeta el código de país y quita el 1 que México ya no usa", () => {
    expect(whatsappLink("+1 (619) 555-0100")).toBe("https://wa.me/16195550100");
    expect(whatsappLink("5216641234567")).toBe("https://wa.me/526641234567");
  });

  it("no arma un enlace con algo que no es un teléfono", () => {
    expect(whatsappLink("")).toBe("");
    expect(whatsappLink("12345")).toBe("");
  });
});
