import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * La cabecera común, anclada a cada pantalla.
 *
 * El rediseño movió títulos y acciones a `PageHeader`; sin anclaje, un refactor
 * del JSX podía devolver una pantalla a su `<header>` propio sin que nada lo
 * notara. Las etiquetas de módulo son el contrato visible: cambian cuando la
 * pantalla cambia de sección, no por casualidad.
 */
const RAIZ = path.resolve(import.meta.dirname, "..", "..");

const PANTALLAS: Array<[string, string]> = [
  ["src/components/quotes/quotes-client.tsx", "Comercial · Cotizador"],
  ["src/components/tasks/tasks-client.tsx", "Trabajo · Tareas"],
  ["src/components/branches/branches-client.tsx", "Comercial · Sucursales"],
  ["src/components/pipeline/pipeline-client.tsx", "Operación · Pipeline"],
  ["src/components/projects/projects-client.tsx", "Trabajo · Proyectos"],
  ["src/components/catalog/catalog-client.tsx", "Comercial · Inventario"],
  ["src/components/expedientes/expedientes-client.tsx", "Trabajo · Documentos"],
  ["src/components/finance/balance-client.tsx", "Comercial · Crédito y Balance"],
  ["src/components/suppliers/suppliers-client.tsx", "Trabajo · Proveedores"],
  ["src/components/broadcasts/broadcasts-client.tsx", "Trabajo · Envíos masivos"],
  ["src/components/inteligencia/intel-client.tsx", "Inteligencia · Mercado"],
  ["src/components/analytics/analytics-client.tsx", "Inteligencia · Marketing"],
  ["src/components/automations/automations-client.tsx", "Operación · Automatizaciones"],
  ["src/components/segmentos/segmentos-client.tsx", "Operación · Segmentos"],
  ["src/components/modulo-insumos/modulo-insumos-client.tsx", "Comercial · Insumos"],
  ["src/components/contratos/contratos-client.tsx", "Comercial · Contratos"],
  ["src/components/commercial/registration-page.tsx", "Inteligencia · Marketing"],
  ["src/components/bookings/bookings-client.tsx", "Operación · Citas"],
  ["src/app/(app)/settings/layout.tsx", "Sistema · Ajustes"],
];

describe("PageHeader en los módulos", () => {
  it.each(PANTALLAS)("%s conserva su cabecera común", (archivo, etiqueta) => {
    const fuente = readFileSync(path.join(RAIZ, archivo), "utf8");
    expect(fuente).toContain('from "@/components/page-header"');
    expect(fuente).toContain(`module="${etiqueta}"`);
  });
});
