import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createItemSchema, updateItemSchema } from "@/lib/project-contract";

const read = (...parts: string[]) => readFileSync(path.join(process.cwd(), ...parts), "utf8");

describe("partidas de proyecto desde inventario", () => {
  it("acepta una referencia de catálogo y moneda al crear, pero no permite cambiar el vínculo al editar", () => {
    const payload = { productId: "cat_123", name: "Servicio de instalación", quantity: 2, unitPrice: 25000, currency: "MXN" };
    expect(createItemSchema.safeParse(payload).success).toBe(true);
    expect(createItemSchema.safeParse({ ...payload, currency: "MX" }).success).toBe(false);
    expect(updateItemSchema.safeParse({ productId: "cat_otra" }).success).toBe(false);
    expect(updateItemSchema.safeParse({ unitPrice: 27000 }).success).toBe(true);
  });

  it("el detalle del proyecto omite la sección obsoleta de productos y servicios", () => {
    const detail = read("src", "components", "projects", "project-detail.tsx");
    const orderedSections = [
      "id=\"nueva-tarea\"",
      ">Etapas del proyecto<",
      "Kanban de tareas",
      "Avance del proyecto",
      "<ProjectControlCards",
      "<ProjectQuotesCard",
      "<ProjectRecordFields",
      ">Historial de etapas<",
    ].map((selector) => detail.indexOf(selector));
    expect(detail).not.toContain("ProjectItemsCard");
    expect(detail).not.toContain("Productos y servicios del proyecto");
    expect(orderedSections.every((index) => index >= 0)).toBe(true);
    expect(orderedSections).toEqual([...orderedSections].sort((a, b) => a - b));
  });

  it("crea proyectos con nombre manual y abre al seleccionar su tarjeta o el acceso lateral", () => {
    const picker = read("src", "components", "projects", "project-type-picker.tsx");
    expect(picker).toContain('id="np-name"');
    expect(picker).toContain("required");
    expect(picker).toContain("const projectName = name.trim()");
    expect(picker).toContain("name: projectName");
    expect(picker).not.toContain('id="np-quote"');
    expect(picker).not.toContain('fetch("/api/quotes?forProject=1&limit=100"');
    expect(picker).not.toContain("quoteId:");
  });

  it("deja anidar cotizaciones hasta que exista una tarea", () => {
    const detail = read("src", "components", "projects", "project-detail.tsx");
    const quotes = read("src", "components", "projects", "project-quotes-card.tsx");
    expect(detail).toContain("canLink={tasks.length > 0}");
    expect(quotes).toContain("if (!canLink) return");
    expect(quotes).toContain("Crea la primera tarea del proyecto para habilitar nuevas cotizaciones");
  });

  it("abre directamente el detalle desde tarjetas y enlaces laterales de proyectos", () => {
    const projects = read("src", "components", "projects", "projects-client.tsx");
    const navigation = read("src", "components", "app-nav.tsx");
    expect(projects).toContain("onClick={() => openProject(p.id)}");
    expect(projects).toContain("aria-label={`Abrir proyecto ${p.name}`}");
    expect(navigation).toContain('href={`/projects?projectId=${encodeURIComponent(project.projectId)}`}');
  });

  it("verifica organización y disponibilidad al tomar el producto en el servidor", () => {
    const service = read("src", "server", "projects", "items.ts");
    expect(service).toContain("scoped(schema.catalogProduct.organizationId, organizationId)");
    expect(service).toContain("!product.available");
    expect(service).toContain("product?.price");
    expect(service).toContain("product?.currency");
  });
});
