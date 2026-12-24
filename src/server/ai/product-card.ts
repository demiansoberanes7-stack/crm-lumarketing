import { isCoordinateKey } from "@/lib/catalog/property-specs";

/**
 * Ficha de producto para el chat, ordenada y separada:
 * nombre, precio, disponibilidad, descripción, ficha técnica y sitio.
 */
type ProductCardInput = {
  name: string;
  price: number;
  currency: string;
  stock: number | null;
  description?: string | null;
  shortDescription: string | null;
  longDescription: string | null;
  websiteUrl: string | null;
  caracteristicas?: Record<string, string> | null;
};

export function stockLabel(stock: number | null): string {
  if (stock === null) return "Consultar disponibilidad";
  if (stock <= 0) return "Agotado por el momento";
  return `${stock} pieza${stock === 1 ? "" : "s"} disponible${stock === 1 ? "" : "s"}`;
}

export function renderProductCard(product: ProductCardInput): string {
  const lines = [
    `*${product.name}*`,
    `Precio: ${formatPrice(product)}`,
    `Disponibilidad: ${stockLabel(product.stock)}`,
  ];
  detailLines(lines, product);
  if (product.websiteUrl) lines.push("", `Sitio: ${product.websiteUrl}`);
  return lines.join("\n");
}

/**
 * Ficha de producto para COMPARTIR con un contacto desde el Inventario.
 * Igual que `renderProductCard` pero SIN la cantidad de piezas: el operador
 * decide si quiere hablar de disponibilidad, así que no se filtra sola.
 */
export function renderProductShare(
  product: ProductCardInput,
  options: { includeWebsiteUrl?: boolean } = {}
): string {
  const lines = [`*${product.name}*`, `Precio: ${formatPrice(product)}`];
  detailLines(lines, product);
  const privateCharacteristic = /(propietario|owner|dueño|dueno|asesor.?id|comisi[oó]n|honorario|nota.?interna|observaci[oó]n.?interna|documento)/i;
  const characteristics = Object.entries(product.caracteristicas ?? {})
    .filter(([key]) => !privateCharacteristic.test(key) && !isCoordinateKey(key))
    .filter(([key, value]) => key.trim() && value.trim())
    .map(([key, value]) => `${key.trim()}: ${value.trim()}`);
  if (characteristics.length) lines.push("", "Ficha técnica", ...characteristics);
  if (options.includeWebsiteUrl !== false && product.websiteUrl) {
    lines.push("", `Sitio: ${product.websiteUrl}`);
  }
  return lines.join("\n");
}

function formatPrice(product: ProductCardInput): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: product.currency,
  }).format(product.price / 100);
}

function detailLines(lines: string[], product: ProductCardInput): void {
  const details = new Set(
    [product.description, product.shortDescription, product.longDescription]
      .map((value) => value?.trim())
      .filter((value): value is string => Boolean(value))
  );
  for (const detail of details) lines.push("", detail);
}
