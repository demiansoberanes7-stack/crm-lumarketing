import { describe, expect, it } from "vitest";

/**
 * El panel del chat del sitio vive en un <iframe> dentro de la web del cliente,
 * es decir: en un origen distinto. Con la cabecera global `X-Frame-Options:
 * SAMEORIGIN` el navegador se niega a pintarlo ("Refused to display ... because
 * it set 'X-Frame-Options' to 'sameorigin'") y el widget queda como una burbuja
 * que no abre nada. Se detectó justo así, en el navegador, no en los tests.
 *
 * Esta prueba fija las dos mitades del contrato: el embed se puede enmarcar y
 * el resto de la app sigue protegido contra clickjacking.
 */
describe("cabeceras del panel embebido", () => {
  it("el chat y los catálogos públicos se pueden enmarcar; el resto sigue protegido", async () => {
    const config = (await import("../../next.config")).default;
    const rules = await config.headers!();

    const embeddable = rules.filter((rule) => ["/embed/webchat", "/c/:path*"].includes(rule.source));
    expect(embeddable).toHaveLength(2);
    for (const rule of embeddable) {
      expect(rule.headers.map((h) => h.key)).not.toContain("X-Frame-Options");
      expect(rule.headers).toContainEqual({
      key: "Content-Security-Policy",
      value: "frame-ancestors *",
      });
    }

    // Una sola regla comodín, y tiene que excluir ambos embeds: dos reglas que
    // fijen la misma clave dejan el resultado a merced del orden interno del
    // servidor, que es exactamente el tipo de fallo que no se ve en local.
    const cacheRules = rules.filter((rule) => rule.source.startsWith("/advisor-web-template/"));
    expect(cacheRules).toHaveLength(6);
    for (const rule of cacheRules) {
      expect(rule.headers).toContainEqual({
        key: "Cache-Control",
        value: "public, max-age=300, s-maxage=600, stale-while-revalidate=60",
      });
    }
    const rest = rules.filter((rule) => !embeddable.includes(rule) && rule.source !== "/sw.js" && rule.source !== "/modelos/:path*" && !cacheRules.includes(rule));
    expect(rest).toHaveLength(1);
    expect(rest[0]!.source).toContain("(?!embed/webchat|c/)");
    expect(rest[0]!.headers).toContainEqual({
      key: "X-Frame-Options",
      value: "SAMEORIGIN",
    });
  });
});
