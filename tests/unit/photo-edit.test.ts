import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanNames, fitSide, improveLight, workArea, zipName } from "@/lib/photo-edit";

const pixels = (...colors: number[][]) => Uint8ClampedArray.from(Array.from({ length: 400 }, (_, i) => [...colors[i % colors.length]!, 255]).flat());
const light = (data: Uint8ClampedArray) => { let sum = 0; for (let i = 0; i < data.length; i += 4) sum += (data[i]! + data[i + 1]! + data[i + 2]!) / 3; return sum / (data.length / 4); };

describe("limpiar fotos en el aparato", () => {
  it("nombres claros, sin repetir y sin salirse de la carpeta", () => {
    expect(cleanNames(["sala.jpg", "Sala.png", "IMG 0012.jpeg", "../../x.jpg", ".jpg"])).toEqual(["sala_limpia.jpg", "Sala_2_limpia.jpg", "IMG_0012_limpia.jpg", "x_limpia.jpg", "foto_limpia.jpg"]);
    expect(zipName("")).toBe("Propiedad_Fotografias_Limpias.zip");
  });
  it("aclara una foto oscura y casi no toca una buena", () => {
    const dark = pixels([20, 20, 20], [50, 50, 50], [80, 80, 80], [110, 110, 110]);
    const before = light(dark);
    improveLight(dark);
    expect(light(dark)).toBeGreaterThan(before + 25);
    const good = pixels([5, 5, 5], [90, 90, 90], [135, 135, 135], [180, 180, 180], [250, 250, 250]);
    const was = light(good);
    improveLight(good);
    expect(Math.abs(light(good) - was)).toBeLessThan(15);
  });
  it("corrige el tono amarillo sin volver gris la foto", () => {
    const yellow = pixels([10, 9, 6], [150, 135, 95], [200, 180, 130], [240, 220, 170]);
    improveLight(yellow);
    const [r, , b] = [yellow[4]!, yellow[5]!, yellow[6]!];
    expect(r - b).toBeLessThan(55);
    expect(r).toBeGreaterThan(b);
    expect(yellow[3]).toBe(255);
  });
  it("trabaja solo alrededor de lo marcado y nunca fuera de la foto", () => {
    expect(workArea({ x: 0, y: 0, width: 40, height: 40 }, 3200, 2400)).toEqual({ x: 0, y: 0, width: 256, height: 256 });
    const edge = workArea({ x: 3000, y: 2300, width: 200, height: 100 }, 3200, 2400);
    expect(edge.x + edge.width).toBe(3200);
    expect(edge.y + edge.height).toBe(2400);
    expect(workArea({ x: 0, y: 0, width: 3000, height: 2000 }, 3200, 2400)).toEqual({ x: 0, y: 0, width: 3200, height: 2400 });
    expect(fitSide(8000, 6000)).toEqual({ width: 3200, height: 2400 });
  });
  it("el modelo es la copia original", () => {
    const file = readFileSync("public/modelos/migan-v2.onnx");
    expect(createHash("sha256").update(file).digest("hex")).toBe("6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b");
  });
});
