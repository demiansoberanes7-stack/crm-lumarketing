import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isOrganizationIncluded,
  isItemIncluded,
  isPublishable,
  propertySlug,
  toChannelProperty,
} from "@/lib/global-channel/property";
import { channelLeadSchema, leadFicha, leadNote } from "@/lib/global-channel/lead";
import { sameSite, siteAddress, siteOrigin, siteUrlSchema, siteSettingsSchema, whatsappNumber } from "@/lib/global-channel/settings";
import {
  createChannelKey,
  extractChannelKey,
  hashChannelPassword,
  verifyChannelPassword,
} from "@/server/global-channel/credentials";
import { globalChannelEnabled } from "@/server/global-channel/flag";

const product = {
  id: "prod_AbC-12345678",
  tipo: "inmueble",
  name: "Torre Ñandú 3",
  price: 325_000_050,
  currency: "MXN",
  estado: "disponible",
  description: "Vista al parque",
  shortDescription: null,
  longDescription: null,
  caracteristicas: {
    Operación: "Venta",
    Recámaras: "3",
    Baños: "2.5",
    "Superficie de construcción": "1,250 m2",
    Colonia: "Altozano",
    Ciudad: "Morelia",
    Propietario: "Nombre Privado",
    "Observaciones internas": "acepta menos",
  },
};
const opts = { crmBaseUrl: "https://crm.example.com", siteUrl: "https://web.example.com/" };

describe("propiedad del canal", () => {
  it("convierte centavos a pesos y lee la ficha con acentos", () => {
    const result = toChannelProperty(product, ["/api/media/a.webp"], opts);
    expect(result).toMatchObject({
      precio: 3_250_000.5,
      operacion: "Venta",
      recamaras: 3,
      banos: 2.5,
      construccion_m2: 1250,
      ubicacion: "Altozano, Morelia",
      image: "https://crm.example.com/api/media/a.webp",
      url: "https://web.example.com/propiedades.html?slug=torre-nandu-3-12345678",
    });
  });

  it("no filtra datos internos de la ficha", () => {
    const json = JSON.stringify(toChannelProperty(product, [], opts));
    expect(json).not.toContain("Nombre Privado");
    expect(json).not.toContain("acepta menos");
  });

  it("sin precio capturado entrega null, no cero", () => {
    expect(toChannelProperty({ ...product, price: 0 }, [], opts).precio).toBeNull();
  });

  it("distingue el slug de propiedades homónimas", () => {
    expect(propertySlug("Romano", "prod_aaaaaaaa")).not.toBe(propertySlug("Romano", "prod_bbbbbbbb"));
  });

  it.each([
    ["inmueble", "disponible", true, true],
    ["producto", "disponible", true, true],
    ["inmueble", "vendido", true, false],
    ["inmueble", "disponible", false, false],
  ])("%s / %s / available=%s → publicada=%s", (tipo, estado, available, expected) => {
    expect(isPublishable({ id: "p", tipo, estado, available, caracteristicas: null })).toBe(expected);
  });
});

describe("selección por instancia y propiedad", () => {
  const rules = [
    { organizationId: "a", productId: null, included: false },
    { organizationId: "a", productId: "a1", included: true },
    { organizationId: "b", productId: "b1", included: false },
  ];
  it("incluye todo lo que no tiene regla", () => {
    expect(isOrganizationIncluded(rules, "nueva")).toBe(true);
    expect(isItemIncluded(rules, { organizationId: "b", id: "b2", tipo: "inmueble" })).toBe(true);
  });
  it("un producto sin regla propia no se publica", () => {
    expect(isItemIncluded(rules, { organizationId: "b", id: "b9", tipo: "producto" })).toBe(false);
  });
  it("la propiedad manda sobre su instancia", () => {
    expect(isItemIncluded(rules, { organizationId: "a", id: "a1", tipo: "producto" })).toBe(true);
    expect(isItemIncluded(rules, { organizationId: "a", id: "a2", tipo: "inmueble" })).toBe(false);
    expect(isItemIncluded(rules, { organizationId: "b", id: "b1", tipo: "inmueble" })).toBe(false);
  });
});

describe("lead del sitio", () => {
  const base = { name: "Juan Pérez", phone: "55 1234 5678", leadType: "propiedad" as const };

  it("agrega 52 a diez dígitos y acepta la asesoría sin correo", () => {
    const lead = channelLeadSchema.parse({ ...base, leadType: "asesoria_gratuita", notes: "Crédito" });
    expect(lead.phone).toBe("525512345678");
    expect(lead.email).toBeNull();
  });

  it("rechaza teléfono corto, correo inválido y tipo desconocido", () => {
    expect(channelLeadSchema.safeParse({ ...base, phone: "12345" }).success).toBe(false);
    expect(channelLeadSchema.safeParse({ ...base, email: "no-es-correo" }).success).toBe(false);
    expect(channelLeadSchema.safeParse({ ...base, leadType: "otro" }).success).toBe(false);
  });

  it("la ficha omite lo vacío para no borrar datos previos", () => {
    const lead = channelLeadSchema.parse({ ...base, email: "Juan@Example.com", budget: "$3,000,000", creditType: "" });
    expect(leadFicha(lead, "Romano")).toEqual({
      email: "juan@example.com",
      presupuesto: "$3,000,000",
      propiedad_interes: "Romano",
    });
    expect(leadNote(lead, "Web", "Romano")).toContain("Propiedad de interés: Romano");
  });
});

describe("credenciales", () => {
  it("guarda huellas, nunca los valores", async () => {
    const { key, keyHash, keyPrefix } = createChannelKey();
    expect(key).toMatch(/^lmk_global_[a-f0-9]{48}$/);
    expect(keyHash).not.toContain(key);
    expect(key.startsWith(keyPrefix)).toBe(true);
    const hash = await hashChannelPassword("contraseña-larga");
    expect(hash).not.toContain("contraseña-larga");
    expect(await verifyChannelPassword(hash, "contraseña-larga")).toBe(true);
    expect(await verifyChannelPassword(hash, "otra")).toBe(false);
    expect(await verifyChannelPassword(hash, "")).toBe(false);
  });

  it("lee la clave de ambos encabezados y descarta claves de otro tipo", () => {
    expect(extractChannelKey(new Headers({ "x-channel-key": "lmk_global_a" }))).toBe("lmk_global_a");
    expect(extractChannelKey(new Headers({ authorization: "Bearer lmk_global_b" }))).toBe("lmk_global_b");
    expect(extractChannelKey(new Headers({ authorization: "Bearer lmk_live_c" }))).toBeNull();
    expect(extractChannelKey(new Headers())).toBeNull();
  });
});

describe("bandera", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("está apagada salvo valor explícito", () => {
    vi.stubEnv("GLOBAL_CHANNEL", "");
    expect(globalChannelEnabled()).toBe(false);
    vi.stubEnv("GLOBAL_CHANNEL", "on");
    expect(globalChannelEnabled()).toBe(true);
  });
});

describe("sitio estático", () => {
  it.each([
    ["https://hol.github.io/portafolio/", "https://hol.github.io/portafolio"],
    ["https://hol.github.io/portafolio/index.html?x=1#y", "https://hol.github.io/portafolio"],
    ["https://web.test", "https://web.test"],
  ])("conserva la ruta de %s", (value, expected) => {
    expect(siteAddress(value)).toBe(expected);
    expect(siteOrigin(value)).toBe(new URL(value).origin);
  });

  it("un dominio nuevo se acepta escrito como sea, con o sin www", () => {
    expect(siteUrlSchema.parse("mi-dominio.mx")).toBe("https://mi-dominio.mx");
    expect(siteUrlSchema.safeParse("no es un sitio").success).toBe(false);
    expect(siteUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
    expect(sameSite("https://mi-dominio.mx/inicio", "https://www.mi-dominio.mx")).toBe(true);
    expect(sameSite("https://mi-dominio.mx", "https://otro.mi-dominio.mx")).toBe(false);
    expect(sameSite("https://mi-dominio.mx", "http://mi-dominio.mx")).toBe(false);
    expect(sameSite("nada", "nada")).toBe(false);
  });

  const contacto = { telefono: "+52 443 111 2233", correo: "a@b.mx", whatsapp: "+52 443 111 2233", privacidad: "https://b.mx/aviso" };

  it("convierte el número de WhatsApp en enlace y respeta los enlaces", () => {
    expect(siteSettingsSchema.parse({ contacto }).contacto?.whatsapp).toBe("https://wa.me/524431112233");
    expect(siteSettingsSchema.parse({ contacto: { ...contacto, whatsapp: "https://wa.link/abc" } }).contacto?.whatsapp).toBe("https://wa.link/abc");
  });

  it("completa el número mexicano y el https que falta", () => {
    expect(siteSettingsSchema.parse({ contacto: { whatsapp: "443 111 2233" } }).contacto?.whatsapp).toBe("https://wa.me/524431112233");
    expect(siteSettingsSchema.parse({ redes: [{ nombre: "Instagram", url: "instagram.com/x" }] }).redes?.[0]?.url).toBe("https://instagram.com/x");
  });

  it("lo vacío no se guarda: el sitio conserva su dato", () => {
    const saved = siteSettingsSchema.parse({ contacto: { whatsapp: "4431112233", telefono: "", correo: " ", privacidad: "" } });
    expect(JSON.parse(JSON.stringify(saved))).toEqual({ contacto: { whatsapp: "https://wa.me/524431112233" } });
  });

  it("lee el número de un enlace directo y no lo inventa de uno corto", () => {
    expect(whatsappNumber("https://wa.me/524431112233")).toBe("524431112233");
    expect(whatsappNumber("https://api.whatsapp.com/send?phone=524431112233")).toBe("524431112233");
    expect(whatsappNumber("https://wa.link/abc")).toBeNull();
    expect(whatsappNumber(undefined)).toBeNull();
  });

  it.each([
    { contacto: { ...contacto, whatsapp: "443111" } },
    { contacto: { ...contacto, whatsapp: "+4431112233" } },
    { contacto: { ...contacto, whatsapp: "https://wa.me.otro.test/52" } },
    { contacto: { ...contacto, telefono: "123" } },
    { contacto: { ...contacto, privacidad: "http://b.mx" } },
    { redes: [{ nombre: "X", url: "javascript:alert(1)" }] },
    { servicios: [{ titulo: "X", foto: "assets/../../x\"onerror" }] },
    { otra: 1 },
  ])("rechaza %j", (value) => {
    expect(siteSettingsSchema.safeParse(value).success).toBe(false);
  });
});
