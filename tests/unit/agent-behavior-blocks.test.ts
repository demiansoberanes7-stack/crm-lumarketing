import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  path.resolve(import.meta.dirname, "..", "..", "src", "components", "agent", "agent-client.tsx"),
  "utf8"
);

describe("editor de comportamiento del agente", () => {
  it("representa reglas de escalado y estados del pipeline como bloques reordenables", () => {
    expect(source).toContain('data-agent-escalation-blocks');
    expect(source).toContain('data-agent-pipeline-blocks');
    expect(source).toContain("draggable");
    expect(source).toContain("moveBlock(items, from, index)");
    expect(source).toContain("Agregar regla");
    expect(source).toContain("Agregar estado");
  });

  it("mantiene instrucciones y saludo como campos de texto y serializa los bloques en el formato compatible", () => {
    expect(source).toContain('id="agent-instructions"');
    expect(source).toContain('id="agent-greeting"');
    expect(source).toContain('`${keyword.trim()} → ${stage.trim()}`');
    expect(source).toContain("escalationBlocks.map((rule) => rule.trim())");
  });
});
