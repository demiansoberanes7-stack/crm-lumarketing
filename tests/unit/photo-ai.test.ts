import { describe, expect, it } from "vitest";
import { cleanNames, nearestRatio, photoFixesSchema, photoPrompt, readAnswer, zipName } from "@/lib/photo-ai";

describe("limpiar fotos", () => {
  it("nombres claros, sin repetir y sin salirse de la carpeta", () => {
    expect(cleanNames(["sala.jpg", "Sala.png", "IMG 0012.jpeg", "../../x.jpg", ".jpg"])).toEqual(["sala_limpia.jpg", "Sala_2_limpia.jpg", "IMG_0012_limpia.jpg", "x_limpia.jpg", "foto_limpia.jpg"]);
    expect(zipName("")).toBe("Propiedad_Fotografias_Limpias.zip");
  });
  it("elige la proporción más parecida", () => {
    expect([[1600, 1200], [1200, 1600], [1920, 1080], [1000, 990], [3000, 2000]].map(([w, h]) => nearestRatio(w!, h!))).toEqual(["4:3", "3:4", "16:9", "1:1", "3:2"]);
  });
  it("nunca pide esconder daños ni inventar muebles", () => {
    expect(photoPrompt(["objetos"])).toMatch(/Never hide or repair damage.*Do not add furniture/);
    expect(photoFixesSchema.safeParse(["otra"]).success).toBe(false);
  });
  it("una respuesta cortada se puede reintentar", () => {
    expect(readAnswer('\n\n{"image":"abc"}')).toEqual({ image: "abc" });
    expect(readAnswer("\n\n")).toMatchObject({ retry: true });
    expect(readAnswer('{"error":"x","retry":false}')).toEqual({ error: "x", retry: false });
  });
});
