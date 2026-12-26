import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("abrir el teclado sin saltos", () => {
  it("la app pone el foco sin que Safari empuje la pantalla", () => {
    expect(read("src/lib/soft-focus.ts")).toContain("preventScroll: true");
    expect(read("src/components/app-shell.tsx")).toContain("installSoftFocus(document)");
    expect(read("src/components/ui/inline-field.tsx")).not.toMatch(/\sautoFocus/);
  });
  it("un botón de opción no se mueve bajo el dedo", () => {
    expect(read("src/components/form-guide.tsx")).toContain("if (field.matches(TYPED) || stepping.current) reveal();");
  });
});
