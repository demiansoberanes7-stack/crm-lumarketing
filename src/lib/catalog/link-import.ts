/**
 * Lo que una página de anuncio dice de una propiedad o un producto.
 *
 * Puro y sin adivinar: primero los datos que la página declara (JSON-LD y
 * etiquetas `og:`), después su texto. Del texto solo se toma un dato si aparece
 * con un único valor; con dos valores distintos se deja vacío y lo captura la
 * persona. El HTML viene de fuera: aquí solo se lee, nunca se muestra ni ejecuta.
 */
export type ListingFields = Partial<Record<
  | "name" | "descripcion" | "precio" | "moneda" | "operacion" | "subtipo"
  | "recamaras" | "banos" | "autos" | "niveles" | "terreno" | "construccion" | "amenidades"
  | "pais" | "estadoUbicacion" | "ciudad" | "colonia" | "calle" | "codigoPostal" | "latitud" | "longitud"
  | "caracteristicas",
  string
>>;

export type LinkListing = {
  /** Dominio del que se leyó, para decirlo en pantalla. */
  source: string;
  /** `null` si la página no deja claro qué es. */
  tipo: "producto" | "inmueble" | null;
  fields: ListingFields;
  photos: string[];
};

const MAX_PHOTOS = 40;

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ntilde: "ñ", Ntilde: "Ñ",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", uuml: "ü",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Uuml: "Ü",
  sup2: "²", deg: "°", iexcl: "¡", iquest: "¿", middot: "·", bull: "•", hellip: "…",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8}\d?);/gi, (whole, code: string) => {
    if (code[0] !== "#") return ENTITIES[code] ?? whole;
    const point = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
  });
}

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const oneLine = (text: string) => decodeEntities(text).replace(/<[^<>]*>/g, " ").replace(/\s+/g, " ").trim();

/** Quita bloques completos (`<script>…</script>`) en una sola pasada: un cierre que falta no la vuelve lenta. */
function dropBlocks(html: string, tag: string): string {
  const lower = html.toLowerCase();
  const close = `</${tag}`;
  let out = "";
  let from = 0;
  for (;;) {
    const start = lower.indexOf(`<${tag}`, from);
    if (start < 0) return out + html.slice(from);
    if (/[a-z0-9-]/.test(lower[start + tag.length + 1] ?? "")) {
      out += html.slice(from, start + tag.length + 1);
      from = start + tag.length + 1;
      continue;
    }
    const end = lower.indexOf(close, start);
    if (end < 0) return out + html.slice(from);
    out += `${html.slice(from, start)}\n`;
    const after = lower.indexOf(">", end);
    if (after < 0) return out;
    from = after + 1;
  }
}

function textOf(html: string): string {
  return decodeEntities(html.replace(/<(?:br|\/?(?:p|div|li|ul|ol|tr|td|th|dt|dd|h[1-6]|section|article|span|strong|b|label))\b[^<>]*>/gi, "\n").replace(/<[^<>]*>/g, " "))
    .split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of tag.matchAll(/([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    out[match[1]!.toLowerCase()] ??= decodeEntities(match[2] ?? match[3] ?? match[4] ?? "").trim();
  }
  return out;
}

function metaTags(html: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [tag] of html.matchAll(/<meta\b[^<>]*>/gi)) {
    const attrs = attributes(tag);
    const key = (attrs.property ?? attrs.name ?? attrs.itemprop ?? "").toLowerCase();
    if (key && attrs.content) out.set(key, [...(out.get(key) ?? []), attrs.content]);
  }
  return out;
}

// ── JSON-LD ──

type Node = Record<string, unknown>;
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const text = (value: unknown): string => (typeof value === "string" ? oneLine(value) : typeof value === "number" ? String(value) : "");
const typesOf = (node: Node) => list(node["@type"]).filter((type): type is string => typeof type === "string").map((type) => type.replace(/^.*[/#]/, ""));

const HOME_TYPES = new Set(["RealEstateListing", "Residence", "House", "SingleFamilyResidence", "Apartment", "ApartmentComplex", "Accommodation", "GatedResidenceCommunity"]);
/** Lo que cuelga de aquí es de otros anuncios o del propio portal. */
const FOREIGN_KEYS = new Set(["isRelatedTo", "isSimilarTo", "itemListElement", "review", "seller", "provider", "publisher", "author", "breadcrumb", "agent", "broker"]);

function jsonLdNodes(html: string): Node[] {
  const found: Node[] = [];
  let left = 3000;
  const walk = (value: unknown, depth: number) => {
    if (depth > 8 || left-- <= 0) return;
    if (Array.isArray(value)) return value.forEach((item) => walk(item, depth + 1));
    if (!isNode(value)) return;
    if (typesOf(value).length) found.push(value);
    for (const [key, child] of Object.entries(value)) if (!FOREIGN_KEYS.has(key)) walk(child, depth + 1);
  };
  const lower = html.toLowerCase();
  for (const match of html.matchAll(/<script\b[^<>]*application\/ld\+json[^<>]*>/gi)) {
    const start = match.index + match[0].length;
    const end = lower.indexOf("</script", start);
    if (end < 0) break;
    try {
      walk(JSON.parse(html.slice(start, end).replace(/[\u0000-\u001f]+/g, " ")), 0);
    } catch { /* Un bloque mal escrito no impide leer los demás. */ }
  }
  return found;
}

/** De cada tipo se usa el único que hay o el que apunta a esta página: una lista de resultados no es un anuncio. */
function mainNodes(nodes: Node[], wanted: (type: string) => boolean, page: URL): Node[] {
  const groups = new Map<string, Node[]>();
  for (const node of nodes) {
    const type = typesOf(node).find(wanted);
    if (type) groups.set(type, [...(groups.get(type) ?? []), node]);
  }
  return [...groups.values()].flatMap((group) => {
    if (group.length === 1) return group;
    const own = group.filter((node) => {
      try { return new URL(text(node.url) || text(node["@id"]), page).pathname === page.pathname; } catch { return false; }
    });
    return own.length === 1 ? own : [];
  });
}

const positive = (value: unknown): string => {
  const raw = isNode(value) ? value.value : value;
  const number = Number(text(raw).replace(/,/g, ""));
  return Number.isFinite(number) && number > 0 ? String(number) : "";
};
/** Metros cuadrados; una medida en otra unidad no se convierte ni se copia. */
const squareMeters = (value: unknown): string => {
  if (isNode(value)) {
    const unit = plain(text(value.unitCode) || text(value.unitText)).replace("²", "2");
    if (unit && !["mtk", "m2", "sqm", "mt2", "mts2", "metros cuadrados"].includes(unit)) return "";
  }
  return positive(value);
};

// ── Texto ──

type Kind = "recamaras" | "banos" | "medios" | "autos" | "niveles" | "terreno" | "construccion";
type Token = { number: string; area: boolean } | { kind: Kind } | null;
const LABELS: Array<[RegExp, Kind]> = [
  [/^(?:recamaras?|habitacion(?:es)?|dormitorios?)$/, "recamaras"],
  [/^(?:medios? banos?)$/, "medios"],
  [/^banos?(?: completos?)?$/, "banos"],
  [/^(?:estacionamientos?|cocheras?|cajon(?:es)? de estacionamiento|lugares de estacionamiento|autos)$/, "autos"],
  [/^(?:niveles|nivel|pisos|plantas)$/, "niveles"],
  [/^(?:superficie de )?(?:terreno|lote)$/, "terreno"],
  [/^(?:superficie )?(?:de )?(?:construccion|construidos?|construida)$/, "construccion"],
];
const TOKENS = /\$?\d[\d,.]*(?:\s*(?:m2|m²|mts2|mts²|mt2|metros cuadrados))?|(?:superficie de )?(?:terreno|lote)\b|(?:superficie )?(?:de )?(?:construccion|construid[oa]s?)\b|cajon(?:es)? de estacionamiento|lugares de estacionamiento|medios? banos?|banos?(?: completos?)?|[a-z²]+|\n/g;
const JOINERS = new Set(["de", "y", "con", "total", "totales", "\n"]);

/**
 * Un anuncio escribe «3 recámaras» o «Recámaras: 3», y en columnas el número de
 * una queda pegado al nombre de la siguiente. Se leen tramos donde número y
 * nombre se alternan y se decide el sentido del tramo completo.
 */
export function readFeatures(source: string): Map<Kind, Set<string>> {
  const found = new Map<Kind, Set<string>>();
  const words = plain(source).match(TOKENS) ?? [];
  const tokens: Token[] = [];
  words.forEach((word, index) => {
    if (JOINERS.has(word)) return;
    if (/^\d/.test(word)) {
      const area = /m|²/.test(word);
      const next = words[index + 1];
      const attached = !area && next !== undefined && !JOINERS.has(next) && !/^[\d$]/.test(next) && !LABELS.some(([label]) => label.test(next));
      const number = word.replace(/\s*(?:m2|m²|mts2|mts²|mt2|metros cuadrados)$/, "").replace(/[.,]+$/, "").replace(/,(?=\d{3}\b)/g, "").replace(",", ".");
      tokens.push(attached || !Number(number) ? null : { number: String(Number(number)), area });
      return;
    }
    const kind = LABELS.find(([label]) => label.test(word))?.[1];
    tokens.push(kind ? { kind } : null);
  });

  const isNumber = (token: Token | undefined): token is { number: string; area: boolean } => Boolean(token && "number" in token);
  const pairs = (run: NonNullable<Token>[], labelFirst: boolean) => {
    const out: Array<[Kind, string]> = [];
    const start = isNumber(run[0]) === labelFirst ? 1 : 0;
    for (let at = start; at + 1 < run.length; at += 2) {
      const [first, second] = [run[at]!, run[at + 1]!];
      const number = isNumber(first) ? first : second;
      const label = isNumber(first) ? second : first;
      if (!isNumber(number) || isNumber(label)) return [];
      const surface = label.kind === "terreno" || label.kind === "construccion";
      const limit = label.kind === "banos" ? /^\d{1,2}(\.5)?$/ : /^\d{1,2}$/;
      if (surface !== number.area || (!surface && !limit.test(number.number))) return [];
      out.push([label.kind, number.number]);
    }
    return out;
  };
  const close = (run: NonNullable<Token>[]) => {
    if (run.length < 2) return;
    const byLabel = pairs(run, true);
    const byNumber = pairs(run, false);
    const chosen = run.length % 2 === 0
      ? (isNumber(run[0]) ? byNumber : byLabel)
      : byLabel.length && byNumber.length ? [] : byLabel.length ? byLabel : byNumber;
    for (const [kind, value] of chosen) found.set(kind, (found.get(kind) ?? new Set()).add(value));
  };
  let run: NonNullable<Token>[] = [];
  for (const token of [...tokens, null]) {
    const previous = run.at(-1);
    if (!token || (previous && isNumber(previous) === isNumber(token))) { close(run); run = []; }
    if (token) run.push(token);
  }
  return found;
}

const only = (values: Set<string> | undefined): string => (values?.size === 1 ? [...values][0]! : "");

function readPrices(source: string): { amounts: Set<string>; currency: string } {
  const amounts = new Set<string>();
  const currencies = new Set<string>();
  for (const match of source.matchAll(/(mxn|mx\$|usd|us\$|\$)\s*\$?\s*(\d[\d,.]{2,})(?:\s*(mxn|m\.n\.|mn\b|pesos|usd|dolares|dólares))?/gi)) {
    const amount = Number(match[2]!.replace(/[.,]+$/, "").replace(/[.,]\d{1,2}$/, "").replace(/[.,]/g, ""));
    if (!amount) continue;
    amounts.add(String(amount));
    const mark = `${match[1]} ${match[3] ?? ""}`.toLowerCase();
    if (/us|d[oó]l/.test(mark)) currencies.add("USD");
    else if (/m/.test(mark) || /pesos/.test(mark)) currencies.add("MXN");
  }
  return { amounts, currency: only(currencies) };
}

const SUBTYPES: Array<[RegExp, string]> = [
  [/\b(?:departamento|depa|depto|apartamento|penthouse)s?\b/, "Departamento"],
  [/\bnaves? industrial(?:es)?\b/, "Nave industrial"],
  [/\blocal(?:es)?(?: comercial(?:es)?)\b/, "Local comercial"],
  [/\bbodegas?\b/, "Bodega"],
  [/\boficinas?\b/, "Oficina"],
  [/\b(?:casas?|residencia)\b/, "Casa"],
  [/\bhectareas\b/, "Hectáreas"],
  [/\b(?:terreno|lote)s?\b/, "Terreno"],
];
/** El que se menciona primero: «Casa en venta con oficina» es una casa. */
function subtypeOf(source: string): string {
  let best = { at: Infinity, name: "" };
  for (const [pattern, name] of SUBTYPES) {
    const at = source.search(pattern);
    if (at >= 0 && at < best.at) best = { at, name };
  }
  return best.name;
}

function operationOf(source: string): string {
  const sale = /\b(?:venta|vende|vendo)\b/.test(source);
  const rent = /\b(?:renta|rento|alquiler|arrendamiento)\b/.test(source);
  return sale === rent ? "" : sale ? "Venta" : "Renta";
}

/** Texto del bloque que la propia página llama «descripción». */
function describedBlock(html: string): string {
  let best = "";
  let checked = 0;
  for (const match of html.matchAll(/<(div|section|article|p)\b[^<>]*(?:class|id|itemprop)\s*=\s*["'][^"'<>]*descri[^"'<>]*["'][^<>]*>/gi)) {
    if (++checked > 12) break;
    const tag = match[1]!.toLowerCase();
    const start = match.index + match[0].length;
    const slice = html.slice(start, start + 40_000);
    let depth = 1;
    let end = -1;
    for (const edge of slice.matchAll(new RegExp(`<(/?)${tag}\\b`, "gi"))) {
      depth += edge[1] ? -1 : 1;
      if (depth === 0) { end = edge.index; break; }
    }
    if (end < 0) continue;
    const content = textOf(slice.slice(0, end)).replace(/^descripci[oó]n(?: del? \w+)?:?\n/i, "");
    if (content.length > best.length) best = content;
  }
  return best;
}

// ── Fotos ──

const NOT_A_PHOTO = /logo|icon|sprite|avatar|placeholder|banner|pixel|favicon|badge|flag|spacer|blank|whatsapp|facebook|loader|loading|captcha|staticmap|\.(?:svg|gif|ico)(?:$|\?)/i;

function photoUrl(raw: string, page: URL): string | null {
  if (!raw || raw.startsWith("data:")) return null;
  try {
    const url = new URL(raw, page);
    if (!/^https?:$/.test(url.protocol) || NOT_A_PHOTO.test(url.pathname) || NOT_A_PHOTO.test(url.pathname + url.search)) return null;
    url.hash = "";
    return url.href.length <= 2048 ? url.href : null;
  } catch { return null; }
}

const largest = (srcset: string) => srcset.split(/,\s+/).map((part) => part.trim().split(/\s+/))
  .sort((a, b) => (parseFloat(b[1] ?? "0") || 0) - (parseFloat(a[1] ?? "0") || 0))[0]?.[0] ?? "";

function pagePhotos(html: string): string[] {
  const out: string[] = [];
  for (const [tag, name] of html.matchAll(/<(img|a)\b[^<>]*>/gi)) {
    const attrs = attributes(tag);
    if (name!.toLowerCase() === "a") {
      if (/\.(?:jpe?g|png|webp)(?:$|\?)/i.test(attrs.href ?? "")) out.push(attrs.href!);
      continue;
    }
    if ([attrs.width, attrs.height].some((side) => side && Number(side) < 200)) continue;
    if (NOT_A_PHOTO.test(`${attrs.class ?? ""} ${attrs.alt ?? ""}`)) continue;
    out.push(largest(attrs["data-srcset"] ?? attrs.srcset ?? "") || attrs["data-src"] || attrs["data-lazy-src"] || attrs["data-original"] || attrs.src || "");
  }
  return out;
}

function imagesOf(value: unknown): string[] {
  return list(value).flatMap((item) => (typeof item === "string" ? [decodeEntities(item)] : isNode(item) ? [text(item.contentUrl) || text(item.url)] : []));
}

/** La misma foto en varios tamaños (`-300x200`, `?w=`) cuenta una vez. */
const samePhoto = (url: string) => url.replace(/[?#].*$/, "").replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/, "");

// ── Lectura completa ──

export function extractListing(html: string, pageUrl: string): LinkListing {
  const page = new URL(pageUrl);
  const meta = metaTags(html);
  const first = (...keys: string[]) => keys.map((key) => meta.get(key)?.[0] ?? "").find(Boolean) ?? "";
  const nodes = jsonLdNodes(html);
  const homes = mainNodes(nodes, (type) => HOME_TYPES.has(type), page);
  const products = mainNodes(nodes, (type) => type === "Product" || type === "ProductGroup", page);
  const main = [...homes, ...products];
  const declared = main.flatMap((node) => [node, ...["itemOffered", "about", "mainEntity"].flatMap((key) => list(node[key]).filter(isNode))]);
  const value = <T extends string>(read: (node: Node) => T | "") => declared.map(read).find(Boolean) ?? "";

  let body = ["script", "style", "noscript", "svg", "template", "nav", "footer", "aside"].reduce(dropBlocks, html);
  body = body.replace(/<!--/g, " ");
  const others = body.search(/>\s*(?:(?:otr[oa]s )?(?:propiedades|inmuebles|anuncios|productos|publicaciones)\s+(?:similares|relacionad[oa]s|recomendad[oa]s|parecid[oa]s)|tambi(?:é|&eacute;)n te (?:puede|podr)|te puede interesar)/i);
  if (others > 0) body = body.slice(0, others);

  const site = first("og:site_name");
  const heading = oneLine(body.match(/<h1\b[^<>]*>([\s\S]{0,600}?)<\/h1>/i)?.[1] ?? "");
  const pageTitle = oneLine(first("og:title", "twitter:title") || (html.match(/<title\b[^<>]*>([^<]{0,400})/i)?.[1] ?? ""));
  const withoutSite = (title: string) => {
    const cut = title.match(/^(.{4,}?)\s+[|–—-]\s+([^|–—]{2,60})$/);
    return cut && (plain(cut[2]!) === plain(site) || page.hostname.replace(/^www\./, "").startsWith(plain(cut[2]!).replace(/\s/g, ""))) ? cut[1]! : title;
  };
  const name = value((node) => text(node.name)) || heading || withoutSite(pageTitle);

  const ldDescription = value((node) => (typeof node.description === "string" ? textOf(decodeEntities(node.description)) : ""));
  const summary = oneLine(first("og:description", "description", "twitter:description"));
  const described = describedBlock(body);
  const descripcion = [ldDescription, described].sort((a, b) => b.length - a.length)[0] || summary;

  const headline = plain([name, heading, pageTitle, decodeURIComponentSafe(page.pathname).replace(/[-_/]+/g, " ")].join(" \n "));
  const subtype = subtypeOf(headline) || (homes.some((node) => typesOf(node).some((type) => type === "Apartment")) ? "Departamento"
    : homes.some((node) => typesOf(node).some((type) => /House|SingleFamily/.test(type))) ? "Casa" : "");
  const operation = value((node) => list(node.offers).filter(isNode).some((offer) => /LeaseOut/i.test(text(offer.businessFunction))) ? "Renta" : "") || operationOf(headline);

  const bodyText = textOf(body);
  const near = readFeatures([name, heading, pageTitle, summary, ldDescription, described].join("\n"));
  const far = readFeatures(bodyText);
  // Si el propio anuncio se contradice, el resto de la página no desempata.
  const feature = (kind: Kind) => only(near.get(kind) ?? far.get(kind));

  const isHome = homes.length > 0 || (Boolean(subtype) && (Boolean(operation) || Boolean(feature("recamaras") || feature("terreno") || feature("construccion"))));
  const tipo = isHome ? "inmueble" : products.length || first("product:price:amount", "og:price:amount") || first("og:type").startsWith("product") ? "producto" : null;

  const offers = declared.flatMap((node) => list(node.offers).filter(isNode));
  const offerPrices = new Set(offers.map((offer) => positive(offer.price) || list(offer.priceSpecification).filter(isNode).map((spec) => positive(spec.price)).find(Boolean) || "").filter(Boolean));
  const metaPrice = positive(first("product:price:amount", "og:price:amount", "price"));
  const nearPrices = readPrices([name, heading, pageTitle, summary, descripcion].join("\n"));
  const farPrices = readPrices(bodyText);
  const written = nearPrices.amounts.size ? nearPrices : farPrices;
  const price = offerPrices.size ? only(offerPrices) : metaPrice || only(written.amounts);
  const statedCurrency = offers.map((offer) => text(offer.priceCurrency) || list(offer.priceSpecification).filter(isNode).map((spec) => text(spec.priceCurrency)).find(Boolean) || "").find(Boolean) || first("product:price:currency", "og:price:currency", "pricecurrency");
  const currency = (statedCurrency || (offerPrices.size || metaPrice ? "" : written.currency)).toUpperCase();
  // Con otra moneda la cifra engañaría: el formulario solo maneja estas dos.
  const usable = !currency || currency === "MXN" || currency === "USD";

  const fields: ListingFields = {};
  const put = (key: keyof ListingFields, content: string) => { if (content) fields[key] = content; };
  put("name", name.slice(0, 300));
  put("descripcion", descripcion.slice(0, 10_000));
  if (usable) { put("precio", price); if (price) put("moneda", currency); }

  if (tipo !== "producto") {
    put("operacion", operation);
    put("subtipo", subtype);
    const bathrooms = value((node) => positive(node.numberOfBathroomsTotal)) || combine(value((node) => positive(node.numberOfFullBathrooms)), value((node) => positive(node.numberOfPartialBathrooms)));
    put("recamaras", value((node) => positive(node.numberOfBedrooms)) || feature("recamaras"));
    put("banos", bathrooms || combine(feature("banos"), feature("medios")));
    put("autos", feature("autos"));
    put("niveles", feature("niveles"));
    put("construccion", value((node) => squareMeters(node.floorSize)) || feature("construccion"));
    put("terreno", value((node) => squareMeters(node.lotSize)) || feature("terreno"));
    put("amenidades", [...new Set(declared.flatMap((node) => list(node.amenityFeature)).map((item) => (isNode(item) ? (item.value === false || /^(?:false|no)$/i.test(text(item.value)) ? "" : text(item.name)) : text(item))).filter(Boolean))].join(", "));
    const address = declared.map((node) => list(node.address)[0]).find((item) => item !== undefined);
    if (isNode(address)) {
      put("calle", text(address.streetAddress));
      put("ciudad", text(address.addressLocality));
      put("estadoUbicacion", text(address.addressRegion));
      put("codigoPostal", text(address.postalCode));
      const country = isNode(address.addressCountry) ? text(address.addressCountry.name) : text(address.addressCountry);
      put("pais", /^mx$/i.test(country) ? "México" : country);
    } else {
      put("ciudad", first("og:locality", "place:location:locality"));
      put("estadoUbicacion", first("og:region"));
    }
    const geo = declared.map((node) => node.geo).find(isNode);
    const point = geo ? [text(geo.latitude), text(geo.longitude)] : [first("place:location:latitude", "og:latitude"), first("place:location:longitude", "og:longitude")];
    const [lat, lon] = point.map(Number);
    if (point[0] && point[1] && lat && lon && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) { put("latitud", point[0]); put("longitud", point[1]); }
  } else {
    const specs = new Map<string, string>();
    for (const node of declared) {
      const brand = isNode(node.brand) ? text(node.brand.name) : text(node.brand);
      if (brand) specs.set("Marca", brand);
      for (const item of list(node.additionalProperty)) {
        if (isNode(item) && text(item.name) && text(item.value)) specs.set(text(item.name).replace(/:/g, "").slice(0, 120), text(item.value).slice(0, 500));
      }
    }
    put("caracteristicas", [...specs].slice(0, 30).map(([key, item]) => `${key}: ${item}`).join("\n"));
  }

  const own = declared.flatMap((node) => [...imagesOf(node.image), ...imagesOf(node.photo)]);
  const shared = [...(meta.get("og:image") ?? []), ...(meta.get("og:image:url") ?? []), ...(meta.get("twitter:image") ?? [])];
  // La galería declarada basta; si trae una o dos, se completa con las de la página.
  const candidates = own.length >= 3 ? own : [...own, ...shared, ...pagePhotos(body)];
  const photos = new Map<string, string>();
  for (const candidate of candidates) {
    const url = photoUrl(candidate, page);
    if (!url || photos.size >= MAX_PHOTOS) continue;
    const key = samePhoto(url);
    if (!photos.has(key) || key === url) photos.set(key, url);
  }
  return { source: page.hostname.replace(/^www\./, ""), tipo, fields, photos: [...photos.values()] };
}

function combine(full: string, half: string): string {
  return full && half ? `${full}.5` : full;
}

function decodeURIComponentSafe(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}
