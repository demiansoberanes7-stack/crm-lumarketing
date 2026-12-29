import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { DEFAULT_FICHA_DESIGN } from "@/lib/business-settings";
import { textWidth } from "@/lib/flyer/helvetica";
import { FREE_FLYER_DEFAULT, FREE_FLYER_LIMITS, freeFlyerSchema, type FreeFlyer } from "@/lib/flyer/free";
import { FLYER_H, FLYER_W, freeArt, layoutFlyer, propertyArt, textOn, type FlyerArt } from "@/lib/flyer/layout";
import {
  displayPhone, FLYER_LAYOUTS, FLYER_LIMITS, flyerDocSchema, priceLabel, qrTarget, resolveFlyer,
  type FlyerDoc, type FlyerProduct, type FlyerSetup, type FlyerStyle,
} from "@/lib/flyer/model";
import { flyerSheetPdf } from "@/server/documents/flyer-pdf";

const style: FlyerStyle = { brand: "ARVEO", tag: "Asesorías totalmente gratis", c1: "#243a8f", c2: "#f59e0b", pl: "Precio", qrMode: "whatsapp", qrl: "", qrt: "Escríbenos" };
const photo = (id: string, isPrimary = false) => ({ id, productId: "p1", url: `/${id}.jpg`, mimeType: "image/jpeg", bytes: 1, width: 1, height: 1, altText: null, position: 0, isPrimary });
const product: FlyerProduct = {
  id: "p1", name: "Casa en venta | Villa del Sol", price: 170_000_000, currency: "MXN", description: "Larga", shortDescription: "Zona tranquila.",
  caracteristicas: {
    Operación: "Venta", Ubicación: "Villa del Sol 1, Tijuana", Financiamiento: "Infonavit", "Superficie de terreno": "90", "Superficie de construcción": "75 m²",
    Recámaras: "2", Baños: "1", "Medios baños": "1", Autos: "2", Niveles: "1", Amenidades: "Cochera, Alberca\nVigilancia", Propietario: "Juan Secreto", "Observaciones internas": "Urge",
  },
  assignedUserId: "u1", available: true, primaryImage: null, images: [photo("a"), photo("b", true), photo("c"), photo("d")],
};
const setup: FlyerSetup = {
  baseStyle: style, visibility: DEFAULT_FICHA_DESIGN, businessPhone: "664 000 0000", templates: [], saved: [], canSetDefault: true,
  businessLogo: null,
  advisors: [
    { userId: "u1", name: "Ana Ruiz", phone: "5216645495385", email: "ana@e2e.test", portalUrl: "https://crm.test/c/org--ana" },
    { userId: "u2", name: "Beto Díaz", phone: "6641112233", email: "beto@e2e.test", portalUrl: "" },
  ],
};
const resolve = (edits = {}, templateId: string | null = null, changes: Partial<FlyerSetup> = {}, item = product) => resolveFlyer(item, { templateId, edits }, { ...setup, ...changes });

/** Ninguna pieza sale del volante ni invade sus márgenes laterales. */
function expectInside(art: FlyerArt) {
  for (const { id } of FLYER_LAYOUTS) expectLayoutInside({ ...art, layout: id });
}

function expectLayoutInside(art: FlyerArt) {
  const { ops } = layoutFlyer(art);
  // Los diseños con bloques de color llegan hasta el marco que imprime una impresora común.
  const margin = art.layout === "clasico" ? 24.9 : 14.3;
  for (const op of ops) {
    const width = op.kind === "text" ? op.width : op.kind === "icon" || op.kind === "qr" ? op.size : op.w;
    const bottom = op.kind === "text" ? op.y : op.y + (op.kind === "icon" || op.kind === "qr" ? op.size : op.h);
    expect(op.x).toBeGreaterThanOrEqual(margin);
    expect(op.x + width).toBeLessThanOrEqual(FLYER_W - margin);
    expect(op.y).toBeGreaterThanOrEqual(9);
    expect(bottom).toBeLessThanOrEqual(FLYER_H - 12);
  }
}

describe("volante de una propiedad", () => {
  it("se llena solo con los datos, las fotos y el asesor de la propiedad", () => {
    const { doc, advisorUserId } = resolve();
    expect(advisorUserId).toBe("u1");
    expect(doc.values).toMatchObject({
      status: "En venta", title: "Casa en venta", loc: "Villa del Sol 1, Tijuana", price: "1,700,000.00", cur: "MXN", fin: "Acepta Infonavit",
      ter: "90 m²", con: "75 m²", rec: "2", ban: "1.5", aut: "2", niv: "1", feat: "Cochera\nAlberca\nVigilancia", info: "Zona tranquila.",
      adv: "Ana Ruiz", tel: "664 549 5385", email: "ana@e2e.test",
    });
    expect(doc.photoIds).toEqual(["b", "a", "c"]);
    expect(JSON.stringify(doc)).not.toMatch(/Secreto|Urge/);
  });

  it("cambia el contacto al elegir otro asesor y respeta lo escrito a mano", () => {
    expect(resolve({ advisorUserId: "u2" }).doc.values).toMatchObject({ adv: "Beto Díaz", tel: "664 111 2233", email: "beto@e2e.test" });
    expect(resolve({ advisorUserId: "u2", tel: "664 999 8877" }).doc.values.tel).toBe("664 999 8877");
    expect(resolve({ advisorUserId: "" }).doc.values).toMatchObject({ adv: "Equipo comercial", tel: "664 000 0000", email: "" });
  });

  it("el precio sigue al inventario salvo que se haya editado", () => {
    const cheaper = { ...product, price: 160_000_000 };
    expect(resolve({ title: "Oportunidad" }, null, {}, cheaper).doc.values).toMatchObject({ title: "Oportunidad", price: "1,600,000.00" });
    expect(resolve({ price: "1,500,000" }, null, {}, cheaper).doc.values.price).toBe("1,500,000");
  });

  it("aplica la plantilla elegida y, sin elegir, la predeterminada", () => {
    const template = (id: string, c1: string, isDefault: boolean) => ({ id, name: id, isDefault, canEdit: true, style: { ...style, c1 } });
    const templates = [template("roja", "#aa0000", false), template("verde", "#00aa00", true)];
    expect(resolve({}, "roja", { templates }).doc.values.c1).toBe("#aa0000");
    expect(resolve({}, null, { templates }).doc.values.c1).toBe("#00aa00");
    expect(resolve({}, "borrada", { templates }).doc.values.c1).toBe("#00aa00");
    expect(resolve({ c1: "#111111" }, "roja", { templates }).doc.values.c1).toBe("#111111");
  });

  it("descarta fotos guardadas que ya no existen", () => {
    expect(resolve({ photoIds: ["d", "borrada"] }).doc.photoIds).toEqual(["d"]);
    expect(resolve({ photoIds: ["borrada"] }).doc.photoIds).toEqual(["b", "a", "c"]);
    expect(resolve({ photoIds: [] }).doc.photoIds).toEqual([]);
  });

  it("respeta lo que el negocio decidió no mostrar", () => {
    const visibility = { ...DEFAULT_FICHA_DESIGN, showPrice: false, showPhone: false, showPhotos: false };
    const { doc } = resolve({}, null, { visibility });
    expect(doc.values).toMatchObject({ price: "", tel: "" });
    expect(doc.photoIds).toEqual([]);
  });

  it("dirige el QR a WhatsApp, a la página del asesor o a un enlace", () => {
    expect(qrTarget(resolve().doc)).toBe("https://wa.me/526645495385");
    expect(qrTarget(resolve({ qrMode: "portal" }).doc)).toBe("https://crm.test/c/org--ana");
    expect(qrTarget(resolve({ qrMode: "portal", advisorUserId: "u2" }).doc)).toBe("https://wa.me/526641112233");
    expect(qrTarget(resolve({ qrMode: "link", qrl: "https://arveo.mx" }).doc)).toBe("https://arveo.mx");
  });

  it("rechaza textos que pasan del tope y enlaces que no son web", () => {
    const { doc } = resolve();
    const valid = (values: Partial<FlyerDoc["values"]>) => flyerDocSchema.safeParse({ ...doc, values: { ...doc.values, ...values } }).success;
    expect(valid({})).toBe(true);
    expect(valid({ title: "x".repeat(FLYER_LIMITS.title + 1) })).toBe(false);
    expect(valid({ info: "x".repeat(FLYER_LIMITS.info + 1) })).toBe(false);
    expect(valid({ qrl: "javascript:alert(1)" })).toBe(false);
    expect(valid({ c1: "red" })).toBe(false);
  });

  it("nunca se sale de los márgenes, ni con todo al tope en mayúsculas", () => {
    const full = Object.fromEntries(Object.entries(FLYER_LIMITS).filter(([key]) => key !== "qrl").map(([key, max]) => [key, "MMMMMM WWWWWWWW ".repeat(40).slice(0, max)]));
    const solid = Object.fromEntries(Object.entries(full).map(([key, value]) => [key, "W".repeat(value.length)]));
    const { doc } = resolve();
    for (const values of [{}, full, { ...solid, tel: "664 549 5385" }, { ...full, feat: Array(8).fill("W".repeat(36)).join("\n") }, solid]) expectInside(propertyArt({ ...doc, values: { ...doc.values, ...values } }));
    expect(layoutFlyer(propertyArt(doc)).clipped).toEqual([]);
    expect(layoutFlyer(propertyArt({ ...doc, values: { ...doc.values, ...full } })).clipped).toContain("info");
  });

  it("usa texto oscuro sobre colores claros", () => {
    expect(textOn("#243a8f")).toBe("#ffffff");
    expect(textOn("#fff3b0")).not.toBe("#ffffff");
  });

  it("formatea teléfonos y precios", () => {
    expect(displayPhone("+52 1 664 549 5385")).toBe("664 549 5385");
    expect(displayPhone("+1 619 555 0100 ext 4")).toBe("+1 619 555 0100 ext 4");
    expect(priceLabel("1700000")).toBe("$1,700,000.00");
    expect(priceLabel("Consultar")).toBe("Consultar");
    expect(textWidth("AV", 10)).toBeCloseTo(13.34, 2);
  });

  it("genera una sola hoja carta aunque falte el archivo de una foto", async () => {
    const { doc } = resolve();
    const pdf = await PDFDocument.load(await flyerSheetPdf(Array(4).fill(propertyArt(doc)), new Map([["a", ["/no/existe.jpg"]]]), "ARVEO"));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  });
});

describe("diseños del volante", () => {
  const texts = (art: FlyerArt) => layoutFlyer(art).ops.flatMap((op) => op.kind === "text" ? [op.text.toUpperCase()] : []).join(" ");

  it("los tres muestran todo el contenido, las fotos y el QR", () => {
    const { doc } = resolve({ feat: "Cochera\nAlberca\nVigilancia\nJardín\nÁreas verdes", info: "Zona tranquila. ".repeat(8).trim() });
    for (const { id } of FLYER_LAYOUTS) {
      const art = { ...propertyArt(doc), layout: id };
      const text = texts(art);
      for (const part of ["ARVEO", "GRATIS", "EN VENTA", "CASA EN VENTA", "TIJUANA", "$1,700,000.00", "INFONAVIT", "90 M²", "RECÁM.", "COCHERA", "ÁREAS VERDES", "ZONA TRANQUILA.", "ANA RUIZ", "664 549 5385", "ANA@E2E.TEST", "ESCRÍBENOS"]) expect(text).toContain(part);
      const { ops, clipped } = layoutFlyer(art);
      expect(clipped).toEqual([]);
      expect(ops.filter((op) => op.kind === "photo")).toHaveLength(3);
      expect(ops.filter((op) => op.kind === "qr")).toHaveLength(1);
    }
  });

  it("mantiene horizontal la foto principal", () => {
    for (const { id } of FLYER_LAYOUTS) {
      const op = layoutFlyer(freeArt({ ...FREE_FLYER_DEFAULT, photo: "fph_1", layout: id })).ops.find((item) => item.kind === "photo");
      expect(op?.kind === "photo" && op.w / op.h).toBeGreaterThan(1.5);
    }
  });

  it("lo guardado sin diseño sigue en el clásico y la plantilla puede traer el suyo", () => {
    expect(propertyArt(resolve().doc).layout).toBe("clasico");
    expect(freeArt(freeFlyerSchema.parse(FREE_FLYER_DEFAULT)).layout).toBe("clasico");
    const templates = [{ id: "t", name: "t", isDefault: true, canEdit: true, style: { ...style, layout: "portada" as const } }];
    expect(propertyArt(resolve({}, null, { templates }).doc).layout).toBe("portada");
    expect(propertyArt(resolve({ layout: "lateral" }, null, { templates }).doc).layout).toBe("lateral");
    expect(freeFlyerSchema.safeParse({ ...FREE_FLYER_DEFAULT, layout: "otro" }).success).toBe(false);
  });
});

describe("logo del volante", () => {
  const business = { id: "empresa", ratio: 4 };
  const drawn = (art: FlyerArt) => layoutFlyer(art).ops.flatMap((op) => (op.kind === "logo" ? [op] : []));
  const words = (art: FlyerArt) => layoutFlyer(art).ops.flatMap((op) => (op.kind === "text" ? [op.text] : [])).join("|");

  it("sale solo el de la empresa, en los tres diseños y sin deformarse", () => {
    for (const { id: layout } of FLYER_LAYOUTS) for (const ratio of [0.4, 1, 4, 12]) for (const photo of [null, "fph_1"]) for (const background of ["#ffffff", "#101820"]) {
      const art = freeArt({ ...FREE_FLYER_DEFAULT, brand: "ARVEO", tag: "Una frase larga para la pastilla", logo: "auto", layout, photo, background }, { ...business, ratio });
      const [logo, ...rest] = drawn(art);
      expect(rest).toEqual([]);
      expect(logo!.w / logo!.h).toBeCloseTo(ratio, 5);
      expect(words(art)).not.toContain("ARVEO");
      expectInside(art);
    }
    expect(drawn(propertyArt(resolve().doc, business))).toHaveLength(1);
  });

  it("se puede quitar, cambiar o dejar sin logo", () => {
    const own = { id: "flg_1", ratio: 2 };
    const flyer = { ...FREE_FLYER_DEFAULT, brand: "ARVEO" };
    expect(drawn(freeArt({ ...flyer, logo: "none" }, business))).toEqual([]);
    expect(words(freeArt({ ...flyer, logo: "none" }, business))).toContain("ARVEO");
    expect(drawn(freeArt({ ...flyer, logo: own }, business))[0]).toMatchObject({ logoId: "flg_1" });
    expect(words(freeArt({ ...flyer, logo: "auto" }, null))).toContain("ARVEO");
    expect(drawn(propertyArt(resolve({ logo: "none" }).doc, business))).toEqual([]);
    expect(freeFlyerSchema.safeParse({ ...flyer, logo: { id: "../../x", ratio: 1 } }).success).toBe(false);
    expect(freeFlyerSchema.safeParse({ ...flyer, logo: { id: "empresa", ratio: 1 } }).success).toBe(false);
  });

  it("los volantes guardados antes conservan la marca escrita", () => {
    expect(drawn(freeArt({ ...FREE_FLYER_DEFAULT, brand: "Casa Creativa" }, business))).toEqual([]);
    expect(drawn(freeArt(FREE_FLYER_DEFAULT, business))).toHaveLength(1);
  });
});

describe("volante de diseño libre", () => {
  const make = (changes: Partial<FreeFlyer> = {}): FreeFlyer => ({ ...FREE_FLYER_DEFAULT, ...changes });
  const texts = (flyer: FreeFlyer) => layoutFlyer(freeArt(flyer)).ops.flatMap((op) => op.kind === "text" ? [op.text] : []).join("|");

  it("imprime solo lo que se escribe, con las etiquetas que se quieran", () => {
    const text = texts(make({ title: "Taller de pintura", lbl: "Informes", adv: "Lupita", specs: [{ label: "Cupo", value: "12" }, { label: "", value: "" }] }));
    expect(text).toContain("TALLER DE PINTURA");
    expect(text).toContain("CUPO");
    expect(text).toContain("INFORMES");
    expect(text).not.toMatch(/ASESOR|RECÁM|TERRENO/);
  });

  it("el QR abre el WhatsApp del número escrito y sin número no hay QR", () => {
    expect(freeArt(make({ tel: "664 111 2233" })).qr).toBe("https://wa.me/526641112233");
    expect(freeArt(make({ tel: "+1 619 555 0100" })).qr).toBe("https://wa.me/16195550100");
    expect(layoutFlyer(freeArt(make({ tel: "" }))).ops.some((op) => op.kind === "qr")).toBe(false);
  });

  it("aprovecha el lugar de la foto cuando no hay y respeta el color de fondo", () => {
    const long = { info: "Texto de prueba para llenar. ".repeat(12), feat: Array(8).fill("Una ventaja más").join("\n"), background: "#101820", ink: "#ffffff" };
    expect(layoutFlyer(freeArt(make({ ...long, photo: null }))).clipped).toEqual([]);
    expect(layoutFlyer(freeArt(make({ ...long, photo: "fph_1" }))).ops.find((op) => op.kind === "photo")).toMatchObject({ background: "#101820" });
  });

  it("nunca se sale de los márgenes con todo al tope", () => {
    const { spec, ...limits } = FREE_FLYER_LIMITS;
    const full = make({
      ...Object.fromEntries(Object.entries(limits).map(([key, max]) => [key, "W".repeat(max)])),
      specs: Array.from({ length: 6 }, () => ({ label: "W".repeat(spec), value: "W".repeat(spec) })),
      tel: "664 111 2233",
    });
    for (const photo of [null, "fph_1"]) expectInside(freeArt({ ...full, photo }));
    expect(freeFlyerSchema.safeParse(full).success).toBe(true);
    expect(freeFlyerSchema.safeParse({ ...full, title: `${full.title}W` }).success).toBe(false);
    expect(freeFlyerSchema.safeParse({ ...full, photo: "../otro" }).success).toBe(false);
  });

  it("pone la marca sin inicial y la foto horizontal a todo lo ancho", () => {
    const { ops } = layoutFlyer(freeArt(make({ brand: "ARVEO", photo: "fph_1" })));
    expect(ops.find((op) => op.kind === "text" && op.text === "ARVEO")).toMatchObject({ x: 25 });
    expect(ops.some((op) => op.kind === "text" && op.text === "A")).toBe(false);
    expect(ops.find((op) => op.kind === "photo")).toMatchObject({ x: 25, w: FLYER_W - 50, h: 139.2 });
  });

  it("abre en horizontal los volantes guardados con foto cuadrada", () => {
    expect(freeFlyerSchema.parse({ ...make(), photoShape: "square" })).toEqual(make());
  });
});
