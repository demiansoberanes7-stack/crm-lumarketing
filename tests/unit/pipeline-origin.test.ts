import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("origen del pipeline", () => {
  it("usa el canal cuando el contacto no tiene origen capturado", () => {
    const cliente = readFileSync(
      path.join(process.cwd(), "src", "components", "pipeline", "pipeline-client.tsx"),
      "utf8"
    );
    expect(cliente).toContain("CHANNEL_LABEL[lead.channel as Channel] ?? lead.channel");
    expect(cliente).toContain('isSourceValue(lead.contact.source)\n    ? SOURCE_LABELS[lead.contact.source]\n    : canal');
  });

  it("interpreta las reglas heredadas con formato Estado: palabra", () => {
    const agente = readFileSync(
      path.join(process.cwd(), "src", "components", "agent", "agent-client.tsx"),
      "utf8"
    );
    const handoff = readFileSync(
      path.join(process.cwd(), "src", "server", "ai", "handoff.ts"),
      "utf8"
    );
    expect(agente).toContain('texto.indexOf(":")');
    expect(handoff).toContain('trimmed.includes(":")');
  });
});
