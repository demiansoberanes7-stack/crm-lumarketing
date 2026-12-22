import { describe, expect, it } from "vitest";
import { inferGenderFromName } from "@/lib/crm/name-gender";

describe("inferGenderFromName", () => {
  it("recognizes common feminine names from full names and ignores accents/case", () => {
    expect(inferGenderFromName("ANAIRIS CASTELLÓN RAMÍREZ")).toBe("female");
    expect(inferGenderFromName("Olivia Quiroz")).toBe("female");
    expect(inferGenderFromName("ANGIE BETANCOURT")).toBe("female");
  });

  it("recognizes common masculine names", () => {
    expect(inferGenderFromName("Efraín Hipólito")).toBe("male");
    expect(inferGenderFromName("Carlos Medina")).toBe("male");
  });

  it("returns unknown for empty or unrecognized names instead of guessing", () => {
    expect(inferGenderFromName("")).toBe("unknown");
    expect(inferGenderFromName("Alex Morgan")).toBe("unknown");
  });
});
