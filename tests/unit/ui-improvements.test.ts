import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");

describe("Mejoras de UI y auditoría", () => {
  it("permite borrar o archivar insumos según su historial", () => {
    const service = read("src", "server", "modulo-insumos", "service.ts");
    const route = read("src", "app", "api", "modulo-insumos", "insumos", "[id]", "route.ts");
    const client = read("src", "components", "modulo-insumos", "modulo-insumos-client.tsx");
    expect(service).toContain("export async function deleteModuloInsumo");
    expect(service).toContain(".for(\"update\")");
    expect(service).toContain("return { deleted: false, archived: true }");
    expect(route).toContain("export const DELETE");
    expect(client).toContain("eliminarInsumo");
    expect(client).toContain("se desactivó en lugar de borrarse");
  });

  it("muestra última actualización en insumos, instructivos, tareas y ofertas", () => {
    const service = read("src", "server", "modulo-insumos", "service.ts");
    const client = read("src", "components", "modulo-insumos", "modulo-insumos-client.tsx");
    const taskPanel = read("src", "components", "tasks", "task-panel.tsx");
    const offers = read("src", "components", "offers", "offers-client.tsx");
    expect(service).toContain("updatedAt: string");
    expect(service).toContain('m.updated_at AS "updatedAt"');
    expect(service).toContain('i.updated_at AS "updatedAt"');
    expect(client).toContain("lastUpdated(material.updatedAt)");
    expect(client).toContain("lastUpdated(instruction.updatedAt)");
    expect(client).toContain("Actualizado:");
    expect(taskPanel).toContain("Última actualización");
    expect(offers).toContain("Actualizado:");
  });

  it("las tareas se despliegan, muestran estado/fecha y se pueden finalizar y archivar", () => {
    const panel = read("src", "components", "tasks", "task-panel.tsx");
    const client = read("src", "components", "tasks", "tasks-client.tsx");
    const migration = read("drizzle", "0103_customer_status_task_archive.sql");
    expect(panel).toContain("aria-expanded={expanded}");
    expect(panel).toContain("Marcar finalizada y archivar");
    expect(panel).toContain("Archivar tarea");
    expect(panel).toContain("archived: true");
    expect(client).toContain("<ModuleSearch");
    expect(client).toContain("task.archivedAt");
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "archived_at"');
  });

  it("permite editar prioridad y estado del cliente y conserva fichas alineadas", () => {
    const contacts = read("src", "components", "contacts", "contacts-client.tsx");
    const route = read("src", "app", "api", "contacts", "[id]", "route.ts");
    const service = read("src", "server", "contacts.ts");
    const migration = read("drizzle", "0103_customer_status_task_archive.sql");
    for (const status of ["activo", "pausado", "cerrado", "perdido"]) {
      expect(contacts).toContain(`{ value: "${status}"`);
      expect(route).toContain(`"${status}"`);
    }
    expect(contacts).toContain('htmlFor="edit-priority"');
    expect(contacts).toContain("min-h-[330px]");
    expect(service).toContain("input.priority");
    expect(service).toContain("input.customerStatus");
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "customer_status"');
  });

  it("el editor de insumos explica cantidad por pieza, merma y precio maestro", () => {
    const client = read("src", "components", "modulo-insumos", "modulo-insumos-client.tsx");
    expect(client).toContain("Cantidad por pieza (q)");
    expect(client).toContain("Lo que se usa para fabricar 1 pieza.");
    expect(client).toContain("Escribe 4 para 4 %; vacío = incompleto.");
    expect(client).toContain("Se toma del catálogo de insumos.");
  });

  it("las palabras clave del pipeline eligen una etapa real", () => {
    const agent = read("src", "components", "agent", "agent-client.tsx");
    expect(agent).toContain('fetch("/api/pipeline/stages?pipeline=prospectos")');
    expect(agent).toContain("stageOptions.map((stage)");
    expect(agent).toContain("Elige la etapa…");
    expect(agent).toContain("Escribe la palabra que dirá el cliente");
  });

  it("diferencia notas de IA, humanas y antiguas, y rotula el teléfono como Contacto", () => {
    const panel = read("src", "components", "inbox", "contact-panel.tsx");
    const expedientes = read("src", "components", "expedientes", "expedientes-client.tsx");
    expect(panel).toContain('entry.source === "ai"\n                          ? "bg-info-tint text-info-text"');
    expect(panel).toContain('entry.source === "manual"\n                            ? "bg-warning-tint text-warning-text"');
    expect(expedientes).toContain("<ModuleSearch");
  });

  it("permite previsualizar y eliminar todo el historial, incluidas notas de clientes", () => {
    const client = read("src", "components", "settings", "data-cleanup-client.tsx");
    const cleanup = read("src", "server", "data-cleanup.ts");
    const preview = read("src", "app", "api", "admin", "data-cleanup", "preview", "route.ts");
    const remove = read("src", "app", "api", "admin", "data-cleanup", "route.ts");
    expect(client).toContain("Todo el historial");
    expect(client).toContain("allDates");
    expect(client).toContain('key: "contactNotes"');
    expect(cleanup).toContain("contactNotes: {");
    expect(preview).toContain("allDates: z.boolean().optional().default(false)");
    expect(remove).toContain("allDates");
    expect(remove).toContain("DELETE_ORDER");
  });

  it("las tarjetas de propiedades ya no muestran el botón Expediente", () => {
    const catalog = read("src", "components", "catalog", "catalog-client.tsx");
    expect(catalog).not.toContain("Expediente");
    expect(catalog).toContain("Asesor asignado");
  });

  it("el guardado de propiedades y productos valida con mensaje visible", () => {
    const catalog = read("src", "components", "catalog", "catalog-client.tsx");
    expect(catalog).toContain("function parseAmountInput(");
    expect(catalog).toContain("Escribe el título del anuncio para guardar la ficha.");
    expect(catalog).toContain("Captura un precio válido para guardar la ficha.");
    expect(catalog).toContain("<Button variant=\"outline\" disabled={saving} onClick={() => void saveProduct(true)}>");
    expect(catalog).toContain("<Button disabled={saving} onClick={() => void saveProduct()}>");
    expect(catalog).toContain("currency: form.moneda");
  });

  it("conserva las etiquetas en cuadrícula de los formularios del CRM", () => {
    const styles = read("src", "app", "globals.css");
    expect(styles).toContain(".form-dialog-section label:not(.flex):not(.grid)");
  });

  it("la bandeja puede recuperar las columnas nuevas aunque la base esté desalineada", () => {
    const guard = read("src", "server", "read-schema.ts");
    expect(guard).toContain("contact ADD COLUMN IF NOT EXISTS is_draft boolean NOT NULL DEFAULT false");
    expect(guard).toContain("contact ADD COLUMN IF NOT EXISTS commission_rate_bps integer");
    expect(guard).toContain("contact_org_draft_idx ON contact (organization_id, is_draft)");
    expect(guard).toContain("project_task ADD COLUMN IF NOT EXISTS start_at timestamp");
    expect(guard).toContain("project_task ADD COLUMN IF NOT EXISTS end_at timestamp");
  });

  it("el webhook entrante puede recuperar su tabla durable si falta", () => {
    const queue = read("src", "server", "webhooks", "inbound-queue.ts");
    expect(queue).toContain("async function ensureInboundSchema()");
    expect(queue).toContain("CREATE TABLE IF NOT EXISTS inbound_webhook_event");
    expect(queue).toContain("inbound_webhook_event_org_provider_key_uq");
    expect(queue).toContain("await ensureInboundSchema();");
  });

  it("las tres secciones nuevas tienen pantalla, API y entrada en el menú", () => {
    const nav = read("src", "config", "nav.ts");
    const command = read("src", "server", "inicio", "commands.ts");
    const segments = read("src", "components", "segmentos", "segmentos-client.tsx");
    const hub = read("src", "components", "ia-automatizacion", "ia-hub-client.tsx");
    const automatizacion = read("src", "app", "(app)", "ia-automatizacion", "page.tsx");
    for (const href of ['"/inicio"', '"/segmentos"', '"/automations"']) expect(nav).toContain(href);
    expect(automatizacion).toContain('redirect("/automations")');
    expect(command).toContain('mode === "preguntar"');
    expect(command).toContain('mode === "crear"');
    expect(segments).toContain("Constructor de segmento");
    expect(hub).toContain("Reglas de ejecución");
  });

  it("Inicio absorbe el Copiloto y Automatizaciones usa un builder visual", () => {
    const inicio = read("src", "components", "inicio", "inicio-client.tsx");
    const flows = read("src", "components", "automations", "automation-flows-client.tsx");
    const copiloto = read("src", "app", "(app)", "copiloto", "page.tsx");
    const segmentos = read("src", "components", "segmentos", "segmentos-client.tsx");
    expect(inicio).toContain("/api/copilot/conversations");
    expect(inicio).toContain("Nueva conversación");
    expect(inicio).toContain("¿En qué estás pensando hoy?");
    expect(inicio).not.toContain("Ver historial");
    expect(inicio).not.toContain("SUGGESTIONS");
    expect(flows).toContain("Arrastra la salida");
    expect(flows).toContain("Configurar nodo");
    expect(copiloto).toContain('redirect("/inicio")');
    expect(segmentos).toContain('optionsFor(rule.field)');
  });

  it("el composer cambia ubicación por envío de ficha con estado y confirmación", () => {
    const composer = read("src", "components", "inbox", "composer.tsx");
    const sendRoute = read("src", "app", "api", "catalog", "[id]", "send", "route.ts");
    expect(composer).not.toContain("Enviar ubicación");
    expect(composer).not.toContain('setPanel("location")');
    expect(composer).toContain('aria-label="Enviar ficha de producto"');
    expect(composer).toContain('fetch("/api/catalog?limit=500")');
    expect(composer).toContain("productStockLabel(product)");
    expect(composer).toContain("archivedProduct(product)");
    expect(composer).toContain("Enviar de todas formas");
    expect(composer).toContain('/api/catalog/${product.id}/send');
    expect(sendRoute).toContain("conversationId: z.string().min(1).max(64)");
  });
});
