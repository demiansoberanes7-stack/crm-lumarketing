/**
 * Ficha para instalar el CRM en el teléfono. Se enlaza solo desde las pantallas
 * del CRM: los catálogos y páginas públicas no deben ofrecer instalarse.
 */
export const dynamic = "force-static";

export function GET() {
  const icon = (size: number, purpose: string) => ({ src: `/api/branding/app-icon?size=${size}${purpose === "maskable" ? "&margen=1" : ""}`, sizes: `${size}x${size}`, type: "image/png", purpose });
  return Response.json({
    id: "/", name: "ARVEO CRM", short_name: "ARVEO CRM", description: "Clientes, propiedades y ventas en un solo lugar.", lang: "es-MX",
    start_url: "/", scope: "/", display: "standalone", orientation: "any",
    background_color: "#ffffff", theme_color: "#ffffff",
    icons: [icon(192, "any"), icon(512, "any"), icon(512, "maskable")],
  }, { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
}
