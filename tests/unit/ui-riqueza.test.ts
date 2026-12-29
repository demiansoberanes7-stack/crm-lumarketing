import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (archivo: string) => readFileSync(path.join(RAIZ, archivo), "utf8");

describe("Riqueza de fichas y consistencia visual", () => {
  it("Roles y Permisos usa componentes del sistema", () => {
    const roles = leer("src/components/settings/roles-permissions-client.tsx");
    expect(roles).toContain("<Card>");
    expect(roles).toContain("<ContactAvatar");
    expect(roles).toContain("<Badge");
    expect(roles).toContain("Crédito y balance");
  });

  it("Crédito y Balance conserva la cabecera común y el módulo renombrado", () => {
    const wrapper = leer("src/components/finance/rentas-y-balance-client.tsx");
    expect(wrapper).toContain('title="Crédito y Balance"');
    expect(wrapper).toContain("<PageHeader");
    expect(wrapper).toContain("data-rentas-tabs");
    const nav = leer("src/config/nav.ts");
    expect(nav).toContain('label: "Crédito y Balance"');
  });

  it("Inventario tiene galería y descarga de ficha con estado legible", () => {
    const catalogo = leer("src/components/catalog/catalog-client.tsx");
    const ficha = leer("src/app/api/catalog/[id]/ficha/route.ts");
    const fotos = leer("src/components/catalog/product-images.tsx");
    expect(catalogo).toContain("ProductGallery");
    expect(catalogo).toContain("data-inventario-galeria");
    expect(catalogo).toContain("/api/catalog/${product.id}/ficha");
    expect(catalogo).toContain("InventoryStatusPill");
    expect(catalogo).toContain("InventoryStatusSelect");
    expect(catalogo).toContain("async function descargarFicha(");
    expect(catalogo).toContain('id="prod-comision"');
    expect(catalogo).toContain("commissionCentsOf");
    expect(catalogo).toContain("Comisiones proyectadas");
    expect(catalogo).toContain("#dcfce7");
    expect(catalogo).toContain('imageForm.set("file", file)');
    expect(catalogo).not.toContain('href={`/api/catalog/${p.id}/ficha`}');
    expect(ficha).toContain("application/pdf");
    expect(ficha).toContain("MAX_PDF_IMAGE_SIDE");
    expect(ficha).toContain('filename="ficha-${fichaSlug(product.name)}.json"');
    // Se sube la foto original: las copias ligeras las hace el servidor.
    expect(fotos).toContain('form.set("file", file)');
    expect(fotos).not.toContain("optimizeProductImage");
  });

  it("el menú móvil se abre desde la cabecera y las secciones del editor se deslizan en una fila", () => {
    const header = leer("src/components/app-header.tsx");
    const styles = leer("src/app/globals.css");
    expect(header).toContain('navOpen ? "Cerrar menú de navegación" : "Abrir menú de navegación"');
    expect(header).toContain("<Menu");
    expect(header).toContain('aria-label={navCollapsed ? "Abrir menú lateral" : "Contraer menú lateral"}');
    expect(header).toContain("<PanelLeftOpen");
    expect(styles).toMatch(/\.form-dialog-pills \{[^}]*overflow-x: auto/);
  });

  it("ofrece todos los créditos y permite fijar la foto principal", () => {
    const catalogo = leer("src/components/catalog/catalog-client.tsx");
    const fotos = leer("src/components/catalog/product-images.tsx");
    const ruta = leer("src/app/api/catalog/[id]/images/route.ts");
    const servicio = leer("src/server/catalog/images.ts");
    expect(leer("src/lib/catalog/financing.ts")).toContain('"Todos los créditos"');
    expect(catalogo).toContain("Palomea todos los que acepta la propiedad.");
    expect(fotos).toContain('title="Marcar como principal"');
    expect(fotos).toContain("setImages((current) => current.map((item) => ({ ...item, isPrimary: item.id === image.id })))");
    expect(fotos).toContain('data?.error?.message ?? "No se pudo actualizar la tira de fotos."');
    expect(ruta).toContain("setPrimaryProductImage(session.organizationId, body.data.primaryId, id)");
    expect(servicio).toContain("...(productId ? [eq(schema.productImage.productId, productId)] : [])");
  });

  it("Pipeline entrega y muestra datos completos de la tarjeta", () => {
    const board = leer("src/app/api/pipeline/board/route.ts");
    expect(board).toContain("qualifiedAt");
    expect(board).toContain("lastMessageAt");
    expect(board).toContain("unreadCount");
    const card = leer("src/components/pipeline/pipeline-client.tsx");
    expect(card).toContain("data-lead-extra");
    expect(card).toContain("data-followup");
  });

  it("Alta de citas tiene una acción explícita", () => {
    const form = leer("src/components/agenda/agenda-form.tsx");
    expect(form).toContain("`Guardar ${");
  });
});
