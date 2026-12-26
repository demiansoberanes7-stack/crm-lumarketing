import { describe, expect, it } from "vitest";
import { LEGAL_LINKS, legalDocument, legalReady } from "@/lib/legal";

describe("documentos legales", () => {
  const company = { name: "Empresa SA", address: "Calle 1", email: "a@b.mx", phone: "", rfc: "" };
  it("usan los datos del negocio y dejan a la vista lo que falta", () => {
    const text = JSON.stringify(LEGAL_LINKS.map(({ slug }) => legalDocument(slug, company)));
    expect(text).toContain("Empresa SA");
    expect(JSON.stringify(legalDocument("privacidad", { ...company, address: "" }))).toContain("[COMPLETAR: domicilio]");
  });
  it("no se pueden publicar mientras algo siga entre corchetes", () => {
    const pending = LEGAL_LINKS.some(({ slug }) => JSON.stringify(legalDocument(slug, company)).includes("[COMPLETAR"));
    expect(legalReady(company)).toBe(!pending);
  });
});
