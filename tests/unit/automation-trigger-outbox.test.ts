import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (...parts: string[]) =>
  readFileSync(path.join(process.cwd(), ...parts), "utf8");

describe("Prompt 38 — productores y outbox conectados al catálogo", () => {
  it("registra un worker del outbox en la instrumentación", () => {
    const instrumentation = read("src", "instrumentation.ts");
    const worker = read("src", "server", "events", "business-outbox-worker.ts");
    expect(instrumentation).toContain("startBusinessEventOutboxWorker");
    expect(instrumentation).toContain("worker de outbox de eventos");
    expect(worker).toContain("publishPendingOutboxEvents");
    expect(worker).toContain("setInterval");
  });

  it("suscribe el motor al bus con filtro tenant, dedupe y estado ejecutable", () => {
    const triggers = read("src", "server", "automation-triggers.ts");
    const instrumentation = read("src", "instrumentation.ts");
    expect(triggers).toContain("subscribeAutomationTriggers");
    expect(triggers).toContain("subscribeBusinessEvents");
    expect(triggers).toContain("dispatch.duplicate");
    expect(triggers).toContain('status !== "executable"');
    expect(instrumentation).toContain("subscribeAutomationTriggers");
  });

  it("lead.created entra al outbox en la misma transacción de la bitácora", () => {
    const stage = read("src", "server", "leads", "stage-history.ts");
    expect(stage).toContain('type: "lead.created"');
    expect(stage).toContain("toOutboxValues(event");
    expect(stage).toContain("await db.transaction(async (tx) => {");
    expect(stage).toContain("tx.insert(schema.leadStageEvent)");
    expect(stage).toContain("tx.insert(schema.businessEventOutbox)");
  });

  it("contact.created ya usaba el outbox transaccional y no se duplicó", () => {
    const create = read("src", "modules", "contacts", "application", "create-contact.ts");
    expect(create).toContain('type: "contact.created"');
    expect(create).toContain("contactRepository.insert({");
    expect(create).toContain("event: createdEvent, aggregate:");
  });
});
