import { describe, expect, it } from "vitest";
import { captionForStorage } from "@/lib/comment-thread";

describe("texto de la publicación de un comentario", () => {
  it("lo que cabe se guarda igual", () => {
    expect(captionForStorage(null)).toBeNull();
    expect(captionForStorage("Menú nuevo 🍪")).toBe("Menú nuevo 🍪");
    expect(captionForStorage("a".repeat(500))).toHaveLength(500);
  });
  it("uno largo se recorta a 500 sin partir un emoji", () => {
    const saved = captionForStorage("🍪".repeat(830))!;
    expect([...saved]).toHaveLength(500);
    expect(saved).toBe(`${"🍪".repeat(499)}…`);
  });
});
