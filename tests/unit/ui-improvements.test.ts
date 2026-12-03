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
    expect(client).toContain("Mostrar archivadas");
    expect(client).toContain("task.archivedAt");
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "archived_at"');
  });

  it("permite editar prioridad y estado del cliente y conserva fichas alineadas", () => {
    const contacts = read("src", "components", "contacts", "contacts-client.tsx");
    const route = read("src", "app", "api", "contacts", "[id]", "route.ts");
    const service = read("src", "server", "contacts.ts");
    const migration = read("drizzle", "0103_customer_status_task_archive.sql");
    for (const status of ["activo", "pausado", "cerrado", "perdido"]) {
      expect(contacts).toContain(`value="${status}"`);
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
    expect(expedientes).toContain("Contacto: {contacto.phone");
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

  it("Expediente navega sólo al contacto vinculado con la propiedad", () => {
    const catalog = read("src", "components", "catalog", "catalog-client.tsx");
    const contacts = read("src", "components", "contacts", "contacts-client.tsx");
    const catalogRoute = read("src", "app", "api", "catalog", "route.ts");
    const offers = read("src", "server", "offers", "service.ts");
    expect(catalog).toContain("disabled={!p.linkedContactId}");
    expect(catalog).toContain("/contacts?contact=${encodeURIComponent(p.linkedContactId)}");
    expect(contacts).toContain('params.set("contactId", openContactId)');
    expect(contacts).toContain("setViewing(linkedContact)");
    expect(catalogRoute).toContain("linkedContactsForProperties");
    expect(offers).toContain("export async function linkedContactsForProperties");
  });

  it("conserva las etiquetas en cuadrícula de los formularios del CRM", () => {
    const styles = read("src", "app", "globals.css");
    expect(styles).toContain(".form-dialog-section label:not(.flex):not(.grid)");
  });
});
