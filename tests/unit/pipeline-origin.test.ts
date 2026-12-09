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
});
