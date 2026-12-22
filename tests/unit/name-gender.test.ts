import { describe, expect, it } from "vitest";
import { inferGenderFromName } from "@/lib/name-gender";

describe("inferGenderFromName", () => {
  it("recognizes common feminine names with casing and accents", () => {
    expect(inferGenderFromName("ANAIRIS CASTELLÓN RAMÍREZ")).toBe("female");
    expect(inferGenderFromName("Olivia Quiroz")).toBe("female");
    expect(inferGenderFromName("ANGIE BETANCOURT")).toBe("female");
  });

  it("recognizes common masculine names", () => {
    expect(inferGenderFromName("Efraín Hipólito")).toBe("male");
    expect(inferGenderFromName("Carlos Medina")).toBe("male");
  });

  it("keeps empty and unrecognized names neutral", () => {
    expect(inferGenderFromName("")).toBe("unknown");
    expect(inferGenderFromName("Alex Morgan")).toBe("unknown");
  });
});
