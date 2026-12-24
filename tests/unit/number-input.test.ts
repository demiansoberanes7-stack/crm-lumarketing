import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { caretAfterFormat, formatNumberText, isNumericText, toPlainNumber } from "@/lib/number-input";
import { NumberInput } from "@/components/ui/number-input";
import { parseMoneyToCents } from "@/lib/money";

describe("formato de números capturados a mano", () => {
  it("separa los miles con coma mientras se escribe", () => {
    expect(["1", "12", "1200", "1200000", "1200000.5"].map((v) => formatNumberText(v))).toEqual(["1", "12", "1,200", "1,200,000", "1,200,000.5"]);
  });
  it("conserva el punto recién escrito", () => {
    expect(formatNumberText("1200.")).toBe("1,200.");
    expect(formatNumberText(".5")).toBe("0.5");
  });
  it("completa los centavos al salir del campo", () => {
    expect(formatNumberText("1200000", { pad: true })).toBe("1,200,000.00");
    expect(formatNumberText("1200.5", { pad: true })).toBe("1,200.50");
    expect(formatNumberText("", { pad: true })).toBe("");
  });
  it("sin decimales solo acepta enteros", () => {
    expect(formatNumberText("12000.75", { decimals: 0 })).toBe("12,000");
  });
  it("entrega el número limpio para guardarlo", () => {
    expect(toPlainNumber("$1,200,000.509 MXN")).toBe("1200000.50");
    expect(toPlainNumber("007")).toBe("7");
    expect(toPlainNumber("-5")).toBe("5");
    expect(toPlainNumber("-5", { negative: true })).toBe("-5");
  });
  it("entiende un monto pegado con formato europeo", () => {
    expect(toPlainNumber("1.200.000,50")).toBe("1200000.50");
  });
  it("no pierde precisión en números grandes", () => {
    expect(formatNumberText("12345678901234567890")).toBe("12,345,678,901,234,567,890");
  });
  it("lo que entrega se guarda en los centavos correctos", () => {
    for (const [text, cents] of [["1,200,000.00", 120_000_000], ["1,200", 120_000], ["1200.5", 120_050], ["850.", 85_000]] as const) {
      expect(parseMoneyToCents(toPlainNumber(text))).toBe(cents);
    }
  });
  it("distingue un número de un texto libre", () => {
    expect(isNumericText("$1,200.00")).toBe(true);
    expect(isNumericText("180 m2")).toBe(false);
  });
  it("mantiene el cursor junto al dígito que se editó", () => {
    // 12|00 → se escribe 9 → 129|00 → 12,9|00
    expect(caretAfterFormat("12900", 3, "12,900")).toBe(4);
    expect(caretAfterFormat("1200", 4, "1,200")).toBe(5);
    expect(caretAfterFormat("1200", 0, "1,200")).toBe(0);
  });
});

describe("NumberInput", () => {
  const html = (props: Partial<Parameters<typeof NumberInput>[0]>) => renderToStaticMarkup(createElement(NumberInput, { value: "", onValueChange: () => {}, ...props }));
  it("muestra el monto guardado con formato", () => {
    expect(html({ value: "1200000.00" })).toContain('value="1,200,000.00"');
    expect(html({ value: 1200000 })).toContain('value="1,200,000.00"');
  });
  it("abre el teclado numérico adecuado y nunca usa type=number", () => {
    expect(html({})).toContain('inputMode="decimal"');
    expect(html({ decimals: 0, pad: false, value: 12000 })).toContain('inputMode="numeric"');
    expect(html({})).not.toContain('type="number"');
  });
  it("abre el teclado numérico también donde se tolera texto", () => {
    expect(html({ allowText: true, min: 0 })).toContain('inputMode="decimal"');
  });
  it("respeta un texto libre ya guardado cuando se le permite", () => {
    expect(html({ value: "180 m2", allowText: true, pad: false })).toContain('value="180 m2"');
  });
});
