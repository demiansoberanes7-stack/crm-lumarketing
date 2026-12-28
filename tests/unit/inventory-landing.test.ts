import { describe, expect, it } from "vitest";
import { landingLogo, landingPage, landingTypes, landingWhatsapp, landingWhatsappUrl, propertyPage, toLandingItem } from "@/lib/inventory-landing";

const product = {
  id: "prod_12345678",
  tipo: "inmueble",
  name: "Casa en Altozano",
  price: 170_000_000,
  currency: "MXN",
  estado: "reservado",
  description: "Vista al parque",
  shortDescription: null,
  longDescription: null,
  caracteristicas: {
    Código: "LMK-001",
    Operación: "Venta",
    Subtipo: "Casa",
    Recámaras: "3",
    Baños: "1.5",
    Financiamiento: "Infonavit, Contado",
    Colonia: "Altozano",
    Ciudad: "Morelia",
    Calle: "Calle Secreta",
    "Número exterior": "4521",
    Ubicación: "Altozano, Morelia",
    Propietario: "Nombre Privado",
    Asesor: "Asesora Interna",
    "Observaciones internas": "acepta menos",
    _enlaceGoogleMaps: "https://maps.app.goo.gl/privado",
    Latitud: "19.123456",
  },
};

describe("landing pública del inventario", () => {
  it("lee la ficha con el precio en el formato del negocio", () => {
    expect(toLandingItem(product)).toMatchObject({
      code: "LMK-001",
      price: "$1,700,000.00",
      kind: "Casa · Venta",
      location: "Altozano, Morelia",
      reserved: true,
      financing: "Infonavit, Contado",
      specs: [{ label: "Recámaras", value: "3" }, { label: "Baños", value: "1.5" }],
    });
  });

  it("no publica ningún dato interno de la ficha", () => {
    const interno = { ...product, commissionRateBps: 400, supplierId: "sup_interno", assignedUserId: "user_interno" };
    const json = JSON.stringify(toLandingItem(interno));
    for (const secret of ["Nombre Privado", "Asesora Interna", "acepta menos", "Calle Secreta", "4521", "maps.app", "19.123456", "400", "interno"]) {
      expect(json).not.toContain(secret);
    }
  });

  it("no publica la calle aunque el formulario la haya puesto en «Ubicación»", () => {
    const { Colonia: _c, Ciudad: _d, ...rest } = product.caracteristicas;
    const item = toLandingItem({ ...product, caracteristicas: { ...rest, Ubicación: "Calle Secreta, 4521" } });
    expect(item.location).toBe("");
    expect(toLandingItem({ ...product, caracteristicas: { Ubicación: "Morelia" } }).location).toBe("Morelia");
  });

  it("sin precio ni código no inventa un cero", () => {
    expect(toLandingItem({ ...product, price: 0, caracteristicas: null })).toMatchObject({ price: null, code: "LMK-12345678", specs: [] });
  });

  it("acota la página pedida y respeta el tipo de inventario", () => {
    expect([landingPage("2", 30), landingPage("99", 30), landingPage("-1", 30), landingPage(["2"], 30), landingPage("1", 0)]).toEqual([2, 2, 1, 1, 1]);
    expect(landingTypes("propiedades")).toEqual(["inmueble"]);
    expect(landingTypes("ambos")).toEqual(["inmueble", "producto"]);
  });

  it("solo acepta un logo que se pueda pintar", () => {
    expect(landingLogo("/api/media/public/org/logo-1.png")).toBe("/api/media/public/org/logo-1.png");
    expect(landingLogo("javascript:alert(1)")).toBeNull();
    expect(landingLogo("//otro.example/x.png")).toBeNull();
    expect(landingLogo("")).toBeNull();
  });
});

describe("botón de WhatsApp", () => {
  it("guarda el número con país y rechaza lo que no es un teléfono", () => {
    expect(landingWhatsapp("664 555 0140")).toBe("526645550140");
    expect(landingWhatsapp("+1 (619) 555-0140")).toBe("16195550140");
    expect(landingWhatsapp("+52 1 664 555 0140")).toBe("526645550140");
    for (const bad of ["", "12345", "+52 664 555 014", "https://wa.me/526645550140", "6645550140 ext 2", "+1234567890123456", null]) expect(landingWhatsapp(bad)).toBe("");
  });

  it("sin número no hay enlace; con número dice qué propiedad es", () => {
    const item = { title: "Casa & jardín | Tijuana" };
    expect(landingWhatsappUrl("", item, "https://crm.test/x")).toBeNull();
    const url = new URL(landingWhatsappUrl("526645550140", item, "https://crm.test/x")!);
    expect(url.origin + url.pathname).toBe("https://wa.me/526645550140");
    expect(url.searchParams.get("text")).toBe("Hola, me interesa: Casa & jardín | Tijuana\nhttps://crm.test/x");
  });
});

describe("enlace de la propiedad para «Sitio web»", () => {
  const input = {
    landing: { enabled: true, whatsapp: "526645550140" },
    origin: "https://crm.example.test",
    short: "/inventario/casa-en-venta",
    assigned: true,
    product: { id: "cat_1", available: true, estado: "disponible" },
    advisor: { code: "abcdef1234", whatsapp: "526645550199" },
  };

  it("lleva la clave del asesor solo si no es el asignado", () => {
    expect(propertyPage(input)).toEqual({ url: "https://crm.example.test/inventario/casa-en-venta", note: "Quien lo abra le escribe al WhatsApp del asesor." });
    expect(propertyPage({ ...input, assigned: false }).url).toBe("https://crm.example.test/inventario/casa-en-venta?a=abcdef1234");
  });

  it("avisa cuando los mensajes no le llegan al asesor", () => {
    expect(propertyPage({ ...input, advisor: { code: "abcdef1234", whatsapp: "" } }).note).toContain("no ha guardado su WhatsApp");
    const sinAsesor = propertyPage({ ...input, advisor: null, landing: { ...input.landing, whatsapp: "" } });
    expect(sinAsesor).toEqual({ url: "https://crm.example.test/inventario/casa-en-venta", note: "Sin asesor asignado: la página no muestra botón de WhatsApp." });
  });

  it("no da enlace a una página que respondería 404", () => {
    expect(propertyPage({ ...input, landing: { ...input.landing, enabled: false } }).url).toBeNull();
    expect(propertyPage({ ...input, product: { ...input.product, estado: "vendido" } }).url).toBeNull();
    expect(propertyPage({ ...input, product: { ...input.product, available: false } }).url).toBeNull();
  });
});
