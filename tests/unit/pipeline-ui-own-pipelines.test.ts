import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("Gestión administrativa de pipelines", () => {
  it("la página resuelve la sesión y entrega rol y usuario al tablero", () => {
    const page = leer("src", "app", "(app)", "pipeline", "page.tsx");
    expect(page).toContain('import { requireSession } from "@/lib/auth/session"');
    expect(page).toContain("const session = await requireSession()");
    expect(page).toContain("<PipelineClient role={session.role} userId={session.userId} />");
  });

  it("el tablero toma el catálogo de la API, respeta ?pipeline= y sincroniza la URL", () => {
    const client = leer("src", "components", "pipeline", "pipeline-client.tsx");
    expect(client).toContain("export function PipelineClient({ role, userId }: { role: string; userId: string }) {");
    expect(client).toContain('fetch("/api/pipelines")');
    expect(client).toContain('list.find((def) => def.key === requested)?.key ?? list[0]?.key ?? "prospectos"');
    expect(client).toContain('url.searchParams.set("pipeline", key)');
    expect(client).toContain("window.history.replaceState(null, \"\",");
    expect(client).toContain("selectedDefinition?.isSystem");
    expect(client).toContain("contactTypeLabels.cliente");
    expect(client).toContain("contactTypeLabels.prospecto");
    expect(client).toContain("displayPipelineDefinitionLabel(def, contactTypeLabels)");
    expect(client).toContain("canManageTeam(role)");
    expect(client).toContain("def.ownerUserId === userId");
    expect(client).toContain("<NewPipelineDialog");
    expect(client).toContain("pipeline={pipeline}");
    expect(client).toContain("pipelines={definitions}");
    expect(client).toContain("void refreshDefinitions(key)");
    expect(client).toContain("Nuevo pipeline");
  });

  it("mantiene nombres consistentes en el selector y colores de marca por canal", () => {
    const client = leer("src", "components", "pipeline", "pipeline-client.tsx");
    expect(client).toContain('whatsapp: "#25d366"');
    expect(client).toContain('instagram: "#e1306c"');
    expect(client).toContain('messenger: "#0099ff"');
    expect(client).toContain("function displayPipelineDefinitionLabel(");
    expect(client).toContain('return definition.key === "clientes" ? labels.cliente : labels.prospecto;');
  });

  it("ofrece la administración de pipelines desde Configuración", () => {
    const page = leer("src", "app", "(app)", "settings", "pipelines", "page.tsx");
    const client = leer("src", "components", "settings", "pipelines-settings-client.tsx");
    const nav = leer("src", "components", "settings", "settings-nav.tsx");
    expect(page).toContain("canManageTeam(session.role)");
    expect(client).toContain('fetch("/api/pipelines")');
    expect(client).toContain('method: "DELETE"');
    expect(client).toContain("Se conservarán sus oportunidades e historial");
    expect(nav).toContain('{ href: "/settings/pipelines", label: "Pipelines" }');
  });

  it("envía el pipeline activo al crear una oportunidad", () => {
    const dialog = leer("src", "components", "pipeline", "new-lead-dialog.tsx");
    expect(dialog).toContain("pipeline: string;");
    expect(dialog).toContain("/api/pipeline/leads?pipeline=${encodeURIComponent(pipeline)}");
  });

  it("el diálogo envía las seis etapas sugeridas con sus tipos y permite renombrarlas", () => {
    const dialog = leer("src", "components", "pipeline", "new-pipeline-dialog.tsx");
    expect(dialog).toContain('fetch("/api/pipelines"');
    expect(dialog).toContain('method: "POST"');
    expect(dialog).toContain("body: JSON.stringify({ name: nombre, stages: limpios })");
    expect(dialog).toContain("onCreated(data.pipeline.key)");

    const plantilla = [
      '{ name: "Nuevo contacto", kind: "open" }',
      '{ name: "Contactado", kind: "open" }',
      '{ name: "Interesado", kind: "qualified" }',
      '{ name: "Negociación", kind: "qualified" }',
      '{ name: "Cierre ganado", kind: "won" }',
      '{ name: "Cierre perdido", kind: "lost" }',
    ];
    for (const fila of plantilla) expect(dialog).toContain(fila);

    expect(dialog).toContain("rename(index, event.target.value)");
    expect(dialog).toContain('aria-label={`Nombre de la etapa ${index + 1}`}');
    expect(dialog).toContain('saving ? "Creando…" : "Crear pipeline"');
    expect(dialog).toContain('role="alert"');
  });
});
