import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { extractListing, readFeatures } from "@/lib/catalog/link-import";
import { readLinkListing, readLinkPhoto } from "@/server/catalog/link-import";

const PAGE = "https://www.portal.test/casa-en-venta-en-otay-123";
const feature = (text: string) => Object.fromEntries([...readFeatures(text)].map(([kind, values]) => [kind, [...values].join("/")]));

describe("readFeatures", () => {
  it.each([
    ["3 recámaras, 2 baños y 1 medio baño", { recamaras: "3", banos: "2", medios: "1" }],
    ["Recámaras: 3\nBaños: 2.5\nEstacionamientos: 2", { recamaras: "3", banos: "2.5", autos: "2" }],
    ["3\nRecámaras\n2\nBaños\n1\nEstacionamiento", { recamaras: "3", banos: "2", autos: "1" }],
    ["Recámaras\n3\nBaños\n2", { recamaras: "3", banos: "2" }],
    ["Terreno: 1,200 m²\nConstrucción: 180 m2", { terreno: "1200", construccion: "180" }],
    ["200 m² de terreno y 150 m² de construcción", { terreno: "200", construccion: "150" }],
    ["Terreno\n3 recámaras\n2 baños", { recamaras: "3", banos: "2" }],
    ["a 10 minutos de la playa, 2 baños", { banos: "2" }],
    ["El terreno tiene 3 accesos", {}],
    ["2 recámaras en planta baja. Otro modelo: 3 recámaras", { recamaras: "2/3" }],
  ])("%s", (text, expected) => expect(feature(text)).toEqual(expected));
});

const LD = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

describe("extractListing", () => {
  it("usa lo que la página declara y toma las fotos de su galería", () => {
    const listing = extractListing(`<title>x</title>${LD({ "@graph": [
      { "@type": "RealEstateListing", name: "Casa en venta en Otay", description: "Casa amplia.<br>Con patio.", offers: { price: "2,350,000", priceCurrency: "MXN" },
        image: ["https://cdn.test/1.jpg", { url: "https://cdn.test/2.jpg" }, "/3.jpg", "https://cdn.test/logo.png"] },
      { "@type": "House", numberOfBedrooms: 3, numberOfFullBathrooms: 2, numberOfPartialBathrooms: 1, floorSize: { value: 150, unitCode: "MTK" }, lotSize: { value: 2000, unitCode: "FTK" },
        address: { streetAddress: "Av. Uno 5", addressLocality: "Tijuana", addressRegion: "Baja California", postalCode: "22000", addressCountry: "MX" },
        geo: { latitude: 32.5, longitude: -116.9 }, amenityFeature: [{ name: "Alberca", value: true }, { name: "Gimnasio", value: false }] },
    ] })}`, PAGE);
    expect(listing).toEqual({
      source: "portal.test", tipo: "inmueble",
      photos: ["https://cdn.test/1.jpg", "https://cdn.test/2.jpg", "https://www.portal.test/3.jpg"],
      fields: {
        name: "Casa en venta en Otay", descripcion: "Casa amplia.\nCon patio.", precio: "2350000", moneda: "MXN", operacion: "Venta", subtipo: "Casa",
        recamaras: "3", banos: "2.5", construccion: "150", amenidades: "Alberca", calle: "Av. Uno 5", ciudad: "Tijuana", estadoUbicacion: "Baja California",
        codigoPostal: "22000", pais: "México", latitud: "32.5", longitud: "-116.9",
      },
    });
  });

  it("sin datos declarados lee el texto y las imágenes, sin las propiedades similares", () => {
    const { fields, photos, tipo } = extractListing(`<meta property="og:site_name" content="Portal"><meta property="og:title" content="Departamento en renta | Portal">
      <nav>Casas en venta</nav><h1>Departamento en renta en Zona Río</h1><p>$18,500 MXN</p><ul><li>2 Recámaras</li><li>1 Baño</li><li>85 m² construcción</li></ul>
      <div class="listing-description"><p>Iluminado y c&eacute;ntrico.</p></div>
      <img src="/logo.png"><img data-src="/f/a-300x200.jpg"><img src="/f/a.jpg"><img srcset="/f/b-400.jpg 400w, /f/b-1200.jpg 1200w"><img src="/i.jpg" width="40">
      <h2>Propiedades similares</h2><p>$9,000</p><p>4 recámaras</p><img src="/otra.jpg">`, "https://portal.test/depto");
    expect(tipo).toBe("inmueble");
    expect(fields).toEqual({ name: "Departamento en renta en Zona Río", descripcion: "Iluminado y céntrico.", precio: "18500", moneda: "MXN", operacion: "Renta", subtipo: "Departamento", recamaras: "2", banos: "1", construccion: "85" });
    expect(photos).toEqual(["https://portal.test/f/a.jpg", "https://portal.test/f/b-1200.jpg"]);
  });

  it("con dos precios o dos operaciones no escoge por la persona", () => {
    const { fields } = extractListing("<h1>Casa en venta o renta</h1><p>Venta $2,000,000</p><p>Renta $15,000</p>", "https://portal.test/x");
    expect(fields).toEqual({ name: "Casa en venta o renta", subtipo: "Casa" });
  });

  it("una lista de resultados no es un anuncio", () => {
    const { fields, photos } = extractListing(LD([1, 2, 3].map((n) => ({ "@type": "House", name: `Casa ${n}`, url: `https://portal.test/c${n}`, numberOfBedrooms: n, image: `https://cdn.test/${n}.jpg` }))), "https://portal.test/casas");
    expect(fields.recamaras).toBeUndefined();
    expect(photos).toEqual([]);
  });

  it("lee productos con sus especificaciones", () => {
    const { tipo, fields } = extractListing(LD({ "@type": "Product", name: "Cámara", brand: { name: "Acme" }, offers: { price: 899.5, priceCurrency: "MXN" }, additionalProperty: [{ name: "Garantía", value: "2 años" }] }), "https://tienda.test/p/1");
    expect(tipo).toBe("producto");
    expect(fields).toEqual({ name: "Cámara", precio: "899.5", moneda: "MXN", caracteristicas: "Marca: Acme\nGarantía: 2 años" });
  });

  it("no copia un precio en una moneda que el formulario no maneja", () => {
    expect(extractListing(LD({ "@type": "Product", name: "X", offers: { price: 10, priceCurrency: "EUR" } }), PAGE).fields.precio).toBeUndefined();
  });

  it("un HTML roto y enorme no lo bloquea", () => {
    const started = Date.now();
    for (const piece of ["<script ", "<nav>", "<div class='descri'>", "<img srcset='", "&#x", "3 recámaras ", "$1,1", "<h1>", "<a href="]) extractListing(piece.repeat(150_000), PAGE);
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 30_000);
});

describe("lectura desde el servidor", () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    const png = Buffer.alloc(64);
    Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(png);
    png.writeUInt32BE(800, 16); png.writeUInt32BE(600, 20);
    const small = Buffer.from(png); small.writeUInt32BE(50, 16);
    const send = (type: string, body: Buffer | string, status = 200, extra = {}) => ({ type, body, status, extra });
    const routes: Record<string, ReturnType<typeof send>> = {
      "/ok": send("text/html", gzipSync("<h1>Casa en venta</h1><p>3 recámaras</p>"), 200, { "content-encoding": "gzip" }),
      "/bomba": send("text/html", gzipSync(Buffer.alloc(20_000_000, 32)), 200, { "content-encoding": "gzip" }),
      "/reto": send("text/html", "<title>Just a moment...</title>"),
      "/clave": send("text/html", "<form><input type='password'></form>"),
      "/vacia": send("text/html", "<h1>Hola</h1>"),
      "/negada": send("text/html", "", 403),
      "/pdf": send("application/pdf", "%PDF"),
      "/sesion": send("text/html", "", 302, { location: "/login?next=1" }),
      "/verifica": send("text/html", "", 302, { location: "/gz/account-verification?go=1" }),
      "/interna": send("text/html", "", 302, { location: "http://169.254.169.254/latest" }),
      "/vueltas": send("text/html", "", 302, { location: "/vueltas" }),
      "/foto.png": send("text/plain", png),
      "/mini.png": send("image/png", small),
      "/falsa.jpg": send("image/jpeg", "<script>alert(1)</script>"),
    };
    server = createServer((req, res) => {
      const route = routes[req.url ?? ""] ?? send("text/html", "", 404);
      res.writeHead(route.status, { "content-type": route.type, ...route.extra }).end(route.body);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    vi.stubEnv("LINK_IMPORT_TEST_HOSTS", "127.0.0.1");
  });
  afterAll(() => { vi.unstubAllEnvs(); server.closeAllConnections(); server.close(); });

  it("descomprime y lee la página", async () => {
    expect((await readLinkListing(`${base}/ok`)).fields).toMatchObject({ operacion: "Venta", subtipo: "Casa", recamaras: "3" });
  });
  it.each([
    ["/bomba", "too_large"], ["/reto", "blocked"], ["/negada", "blocked"], ["/clave", "login"], ["/sesion", "login"], ["/vacia", "empty"],
    ["/verifica", "login"], ["/pdf", "not_html"], ["/nada", "not_found"], ["/interna", "private"], ["/vueltas", "unreachable"],
  ])("%s → %s", async (path, code) => { await expect(readLinkListing(base + path)).rejects.toMatchObject({ code }); });
  it.each([["ftp://a.test/x", "invalid"], ["https://u:p@a.test/", "invalid"], ["https://a.test:8080/", "invalid"], ["http://10.0.0.1/", "private"], ["http://[::1]/", "private"], ["http://2130706433/x", "private"]])(
    "rechaza %s", async (url, code) => {
      vi.stubEnv("LINK_IMPORT_TEST_HOSTS", "");
      await expect(readLinkListing(url)).rejects.toMatchObject({ code });
      vi.stubEnv("LINK_IMPORT_TEST_HOSTS", "127.0.0.1");
    });
  it("en producción la excepción de pruebas no existe", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(readLinkListing(`${base}/ok`)).rejects.toMatchObject({ code: "invalid" });
    vi.stubEnv("NODE_ENV", "test");
  });
  it("una foto se reconoce por su contenido", async () => {
    expect((await readLinkPhoto(`${base}/foto.png`)).image).toMatchObject({ mime: "image/png", width: 800 });
    await expect(readLinkPhoto(`${base}/falsa.jpg`)).rejects.toMatchObject({ code: "bad_photo" });
    await expect(readLinkPhoto(`${base}/mini.png`)).rejects.toMatchObject({ code: "bad_photo" });
  });
});
