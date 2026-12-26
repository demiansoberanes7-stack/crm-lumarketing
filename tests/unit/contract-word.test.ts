import { describe, expect, it } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { fieldKey, fillText, wordFieldsIn } from "@/lib/contract-word";
import { fillWord, fillXml, openWord } from "@/server/contratos/word-templates";

const run = (text: string, format = "") => `<w:r>${format}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const word = (body: string, extra: Record<string, Uint8Array> = {}) => zipSync({
  "[Content_Types].xml": strToU8("<Types/>"), "word/document.xml": strToU8(`<w:document><w:body>${body}</w:body></w:document>`), ...extra,
});
const documentOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)["word/document.xml"]!);

describe("contratos propios en Word", () => {
  it("reconoce el mismo dato escrito de varias formas", () => {
    expect(fieldKey("Nombre del cliente")).toBe("COMPRADOR");
    expect(fieldKey(" número de lote ")).toBe("NUMERO_DE_LOTE");
    expect(wordFieldsIn("{{COMPRADOR}} y {{ comprador }}, lote {{Número de lote}}").map((field) => [field.key, field.source]))
      .toEqual([["COMPRADOR", "cliente"], ["NUMERO_DE_LOTE", "propio"]]);
  });

  it("deja a la vista lo que falta y escribe las fechas completas", () => {
    expect(fillText("{{FECHA_FIRMA}} · {{MONTO}}", { FECHA_FIRMA: "2027-01-10" })).toBe("10 de enero de 2027 · [PENDIENTE: MONTO TOTAL]");
  });

  it("llena un dato que Word partió en trozos y conserva su formato", () => {
    const bold = "<w:rPr><w:b/></w:rPr>";
    const filled = fillXml(`<w:p>${run("Sr. ")}${run("{{COMP", bold)}${run("RADOR}")}${run("}, presente")}</w:p>`, { COMPRADOR: "Ana & José" });
    expect(filled).toContain(`<w:r>${bold}<w:t xml:space="preserve">Ana &amp; José</w:t></w:r>`);
    expect(filled.replace(/<[^>]+>/g, "")).toBe("Sr. Ana &amp; José, presente");
  });

  it("no toca los párrafos sin datos ni las etiquetas vacías", () => {
    const xml = `<w:p w:id="1"/><w:p>${run("Igual")}<w:r><w:t xml:space="preserve"/></w:r></w:p>`;
    expect(fillXml(xml, {})).toBe(xml);
    expect(fillXml(`<w:p><w:r><w:t xml:space="preserve"/></w:r>${run("{{MONTO}}")}</w:p>`, { MONTO: "1,200,000.00" })).toContain(">1,200,000.00<");
  });

  it("el valor no puede inyectar etiquetas ni otra clave", () => {
    const text = documentOf(fillWord(word(`<w:p>${run("{{COMPRADOR}}")}</w:p>`), { COMPRADOR: "</w:t><x/>{{MONTO}}", MONTO: "1" }));
    expect(text).toContain("&lt;/w:t&gt;&lt;x/&gt;{{MONTO}}");
  });

  it("también llena encabezados", () => {
    const filled = fillWord(word(`<w:p>${run("Texto")}</w:p>`, { "word/header1.xml": strToU8(`<w:hdr><w:p>${run("{{CIUDAD}}")}</w:p></w:hdr>`) }), { CIUDAD: "Tijuana" });
    expect(strFromU8(unzipSync(filled)["word/header1.xml"]!)).toContain("Tijuana");
  });

  it("rechaza lo que no es Word, las macros y las bombas de compresión", () => {
    expect(() => openWord(strToU8("hola"))).toThrow(/No se pudo abrir/);
    expect(() => openWord(zipSync({ "a.txt": strToU8("x") }))).toThrow(/no es un documento/);
    expect(() => openWord(word("", { "word/vbaProject.bin": strToU8("x") }))).toThrow(/macros/);
    expect(() => openWord(word("", { "word/media/a.bmp": new Uint8Array(41_000_000) }))).toThrow(/demasiado pesado/);
  });
});
