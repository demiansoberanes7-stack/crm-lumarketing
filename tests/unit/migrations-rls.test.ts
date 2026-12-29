import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Desde la 0192 todas las tablas llevan su segunda cerradura; una nueva no puede llegar sin ella. */
describe("tablas nuevas", () => {
  it("encienden ROW LEVEL SECURITY en la misma migración que las crea", () => {
    for (const file of readdirSync("drizzle").filter((name) => /^\d{4}_.*\.sql$/.test(name) && Number(name.slice(0, 4)) > 192)) {
      const text = readFileSync(`drizzle/${file}`, "utf8");
      for (const [, table] of text.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?"?(\w+)"?/gi)) {
        expect(text, `${file}: falta ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`).toMatch(new RegExp(`ALTER TABLE "?${table}"? ENABLE ROW LEVEL SECURITY`, "i"));
      }
    }
  });
});
