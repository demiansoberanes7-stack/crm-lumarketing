import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (...parts: string[]) =>
  readFileSync(path.join(process.cwd(), ...parts), "utf8");

describe("Prompt 38 — disparadores conectados al catálogo versionado", () => {
  it("inbox prepara message.received antes de invocar el motor", () => {
    const ingest = read("src", "server", "inbox", "ingest.ts");
    expect(ingest).toContain('type: "message.received"');
    expect(ingest).toContain("prepareAutomationTrigger(event, organizationId)");
    expect(ingest).toContain('dispatch.registration.status !== "executable"');
    expect(ingest).toContain("runFlowsForMessage({");
  });

  it("stage-history prepara lead.stage.changed antes de invocar el motor", () => {
    const stage = read("src", "server", "leads", "stage-history.ts");
    expect(stage).toContain('type: "lead.stage.changed"');
    expect(stage).toContain("prepareAutomationTrigger(event, input.organizationId)");
    expect(stage).toContain("runFlowsForStageChange({");
  });

  it("losproductores usan el sobre validado del catálogo (source/payload)", () => {
    const catalog = read("src", "lib", "events", "business", "catalog.ts");
    expect(catalog).toContain('type: z.literal("message.received")');
    expect(catalog).toContain('type: z.literal("lead.stage.changed")');
  });

  it("conecta las altas de contacto y lead con handlers del servicio", () => {
    const triggers = read("src", "server", "automation-triggers.ts");
    const flows = read("src", "server", "automation-flows", "service.ts");
    expect(triggers).toContain('handler: "runFlowsForContactCreated"');
    expect(triggers).toContain('handler: "runFlowsForNewLead"');
    expect(flows).toContain('node.subtype === disparador');
    expect(flows).toContain('return runFlows(input, "new_lead")');
    expect(flows).toContain('return runFlows(input, "contact_created")');
  });

  it("exige permisos de administración para configurar o probar flujos", () => {
    const routes = read("src", "app", "api", "automation-flows", "route.ts");
    const publish = read("src", "app", "api", "automation-flows", "publish", "route.ts");
    const run = read("src", "app", "api", "automation-flows", "run", "route.ts");
    expect(routes).toContain('withPermission("settings:read"');
    expect(routes).toContain('withPermission("settings:write"');
    expect(publish).toContain('withPermission("settings:write"');
    expect(run).toContain('withPermission("settings:write"');
  });
});
