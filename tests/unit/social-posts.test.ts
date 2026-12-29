import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { EMPTY_NAV_PREFERENCES, navItemsFor, withoutModules } from "@/config/nav";
import { toLandingItem } from "@/lib/inventory-landing";
import { postState, proposedText, publishProblem, scheduleProblem, socialPostSchema, videoProblem } from "@/lib/social-posts";
import { isPublicMediaPath } from "@/server/media-path";
import { toSocialJpeg } from "@/server/social/media";

const now = new Date("2026-12-28T18:00:00Z");
const inMinutes = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const post = { body: "Hola", link: null, photos: [1], facebook: true, instagram: true };

describe("publicaciones en redes", () => {
  it("resume los dos canales en un estado", () => {
    expect(postState(["off", "off"], null, now)).toBe("borrador");
    expect(postState(["draft", "off"], null, now)).toBe("borrador");
    expect(postState(["scheduled", "waiting"], inMinutes(60), now)).toBe("programada");
    expect(postState(["waiting", "off"], null, now)).toBe("enviando");
    expect(postState(["scheduled", "off"], inMinutes(-1), now)).toBe("enviando");
    expect(postState(["published", "off"], null, now)).toBe("publicada");
    expect(postState(["published", "failed"], null, now)).toBe("error");
    expect(postState(["published", "waiting"], null, now)).toBe("enviando");
  });

  it("dice qué falta antes de publicar", () => {
    expect(publishProblem(post)).toBeNull();
    expect(publishProblem({ ...post, facebook: false, instagram: false })).toContain("Elige dónde");
    expect(publishProblem({ ...post, photos: [] })).toContain("al menos una foto");
    expect(publishProblem({ ...post, photos: [], instagram: false })).toBeNull();
    expect(publishProblem({ ...post, body: " ", photos: [], instagram: false })).toContain("Escribe un texto");
    expect(publishProblem({ ...post, body: "a".repeat(2201) })).toContain("2200");
    expect(publishProblem({ ...post, body: "a".repeat(2201), instagram: false })).toBeNull();
    expect(publishProblem({ ...post, body: "#a ".repeat(31) })).toContain("hashtags");
    expect(publishProblem({ ...post, body: "correo@dominio.mx ".repeat(25) })).toBeNull();
  });

  it("cada formato pide lo suyo", () => {
    const reel = { ...post, kind: "reel" as const, photos: [] };
    expect(publishProblem(reel)).toContain("video del reel");
    expect(publishProblem({ ...reel, video: "v" })).toBeNull();
    expect(publishProblem({ ...reel, video: "v", body: "a".repeat(2201) })).toContain("2200");
    const story = { ...post, kind: "story" as const, body: "" };
    expect(publishProblem(story)).toBeNull();
    expect(publishProblem({ ...story, photos: [] })).toContain("historia");
    expect(publishProblem({ ...story, photos: [1, 2] })).toContain("una sola foto");
    expect(publishProblem({ ...story, photos: [], video: "v" })).toBeNull();
    const video = { bytes: 5_000_000, seconds: 30, width: 1080, height: 1920 };
    expect(videoProblem("reel", video)).toBeNull();
    expect(videoProblem("reel", { ...video, seconds: 90.3 })).toBeNull();
    expect(videoProblem("reel", { ...video, seconds: 95 })).toContain("90");
    expect(videoProblem("story", { ...video, seconds: 75 })).toContain("60");
    expect(videoProblem("reel", { ...video, seconds: 2 })).toContain("al menos 3");
    expect(videoProblem("reel", { ...video, width: 1920, height: 1080 })).toContain("vertical");
    expect(videoProblem("reel", { ...video, width: 360, height: 640 })).toContain("calidad");
    expect(videoProblem("reel", { ...video, bytes: 200 * 1024 * 1024 })).toContain("100 MB");
  });

  it("solo programa entre 10 minutos y 30 días", () => {
    expect(scheduleProblem(null, now)).toContain("día y la hora");
    expect(scheduleProblem(inMinutes(9), now)).toContain("10 minutos");
    expect(scheduleProblem(inMinutes(10), now)).toBeNull();
    expect(scheduleProblem(inMinutes(30 * 1440), now)).toBeNull();
    expect(scheduleProblem(inMinutes(30 * 1440 + 1), now)).toContain("30 días");
  });

  it("propone texto sin datos internos", () => {
    const text = proposedText(toLandingItem({
      id: "cp_1", tipo: "inmueble", name: "Casa en Del Valle", price: 250_000_000, currency: "MXN", estado: "disponible",
      description: "Amplia y con luz.", shortDescription: null, longDescription: null,
      caracteristicas: { Calle: "Pilares 123", Ubicación: "Pilares 123", Recámaras: "3", Propietario: "Juan Secreto", "Teléfono del propietario": "5512345678", Comisión: "5%" },
    } as unknown as Parameters<typeof toLandingItem>[0]));
    expect(text).toContain("Casa en Del Valle");
    expect(text).toContain("Recámaras: 3");
    expect(text).toContain("2,500,000");
    expect(text).not.toMatch(/Pilares|Secreto|5512345678|5%/);
  });

  it("no acepta archivos ni enlaces ajenos", () => {
    const base = { requestKey: "abcdefgh1", body: "", link: "", productId: null, photos: [], facebook: true, instagram: false, action: "borrador" };
    expect(socialPostSchema.parse(base).link).toBeNull();
    for (const change of [{ photos: [{ file: "../../x.jpg" }] }, { photos: [{ file: "logo-1.png" }] }, { link: "javascript:alert(1)" }, { action: "borrar" }]) {
      expect(socialPostSchema.safeParse({ ...base, ...change }).success, JSON.stringify(change)).toBe(false);
    }
    expect(isPublicMediaPath(["social", "sph_abcdefghij.jpg"])).toBe(true);
    for (const path of [["social"], ["social", "otro.jpg"], ["social", "x", "sph_abcdefghij.jpg"]]) expect(isPublicMediaPath(path)).toBe(false);
  });

  it("deja las fotos en JPEG y en la proporción que Instagram acepta", async () => {
    for (const [width, height] of [[1200, 900], [900, 1200], [600, 1600], [3000, 800], [2000, 1000], [200, 200]] as const) {
      const source = await sharp({ create: { width, height, channels: 4, background: "#3366cc" } }).png().toBuffer();
      const out = await sharp(await toSocialJpeg(source)).metadata();
      const ratio = out.width / out.height;
      expect(out.format).toBe("jpeg");
      expect(ratio, `${width}x${height} → ${out.width}x${out.height}`).toBeGreaterThanOrEqual(0.799);
      expect(ratio).toBeLessThanOrEqual(1.91);
      expect(out.width).toBeGreaterThanOrEqual(320);
      expect(out.width).toBeLessThanOrEqual(1440);
    }
    await expect(toSocialJpeg(new TextEncoder().encode("no es foto"))).rejects.toThrow();
  });

  it("apagado, el módulo no sale en ningún menú", () => {
    const hrefs = (ads: boolean) => navItemsFor({ agenda: true }, withoutModules(EMPTY_NAV_PREFERENCES, { ads }), "owner").map((item) => item.href);
    expect(hrefs(true)).toContain("/publicaciones");
    expect(hrefs(false)).not.toContain("/publicaciones");
  });
});
