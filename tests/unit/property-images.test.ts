import { describe, expect, it } from "vitest";
import {
  checkPropertyPhotoUpload,
  normalizePropertyPhotoAltText,
  propertyPhotoPath,
  propertyPhotoUrl,
} from "@/lib/property-images";
import { isPublicMediaPath } from "@/server/media-path";

const png = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
  0, 0, 0, 4, 0, 0, 0, 4,
]);
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 2, 0, 0, 0, 0, 0, 0]);
const gif = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0]);

describe("fotos privadas de propiedades", () => {
  it.each([
    [png, "image/png"],
    [jpeg, "image/jpeg"],
  ] as const)("acepta formato permitido por firma (%s)", (bytes, mime) => {
    const result = checkPropertyPhotoUpload(bytes, 0);
    expect(result).toMatchObject({ ok: true, mime });
  });

  it("rechaza bytes que no corresponden a una foto admitida", () => {
    expect(checkPropertyPhotoUpload(gif, 0)).toMatchObject({
      ok: false,
      rejection: { code: "not_an_image" },
    });
    expect(checkPropertyPhotoUpload(new TextEncoder().encode("<html>"), 0)).toMatchObject({
      ok: false,
      rejection: { code: "not_an_image" },
    });
  });

  it("aplica límite de 10 MiB y máximo de cuatro fotos", () => {
    const oversized = new Uint8Array(10 * 1024 * 1024 + 1);
    oversized.set(png);
    expect(checkPropertyPhotoUpload(oversized, 0)).toMatchObject({
      ok: false,
      rejection: { code: "too_large" },
    });
    expect(checkPropertyPhotoUpload(png, 4)).toMatchObject({
      ok: false,
      rejection: { code: "limit_reached" },
    });
  });

  it("genera rutas privadas/URLs derivadas y sanea alt text", () => {
    expect(propertyPhotoPath("prop_1", "pph_1", "image/jpeg")).toBe(
      "properties/prop_1/pph_1.jpg"
    );
    expect(propertyPhotoUrl("pph_1")).toBe("/api/fotos/pph_1/contenido");
    expect(normalizePropertyPhotoAltText("  fachada   norte ")).toBe("fachada norte");
    expect(normalizePropertyPhotoAltText("  ")).toBeNull();
  });

  it("no coloca fotos inmobiliarias en el allowlist de media pública", () => {
    expect(isPublicMediaPath(["properties", "prop_1", "pph_1.jpg"])).toBe(false);
  });
});
