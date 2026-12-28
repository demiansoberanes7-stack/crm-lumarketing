import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { numericKeyboard } from "@/components/ui/input";

const read = (path: string) => readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8");

describe("teclado de los campos numéricos", () => {
  it("con punto para importes, solo dígitos para enteros", () => {
    expect(numericKeyboard("number", "0", "0.01")).toBe("decimal");
    expect(numericKeyboard("number", 1, undefined)).toBe("numeric");
    expect(numericKeyboard("number", 0, 1)).toBe("numeric");
  });

  it("no quita el signo negativo ni toca los campos de texto", () => {
    expect(numericKeyboard("number", undefined, undefined)).toBeUndefined();
    expect(numericKeyboard("number", "-100", "1")).toBeUndefined();
    expect(numericKeyboard("text", 0, 1)).toBeUndefined();
  });
});

describe("ventanas con formulario", () => {
  it.each([
    "ui/step-dialog", "ui/register-options", "tasks/new-task-dialog", "offers/offers-client",
    "pipeline/new-lead-dialog", "pipeline/amount-dialog", "pipeline/loss-reason-dialog", "pipeline/new-pipeline-dialog",
    "contacts/schedule-message-dialog", "contacts/import-contacts-dialog", "email/new-account-dialog", "settings/webhooks-client",
  ])("%s deja fijos el título y los botones en teléfono", (name) => {
    const source = read(`components/${name}.tsx`);
    for (const part of ["sheet-overlay fixed", '"sheet ', "sheet-head", ...(name === "ui/register-options" ? [] : ["sheet-foot"])]) expect(source).toContain(part);
  });
});

describe("un solo botón para registrar", () => {
  it.each(["finance/new-payment-dialog", "finance/new-expense-dialog", "finance/new-receivable", "projects/project-register"])("%s se llena por pasos", (name) => {
    expect(read(`components/${name}.tsx`)).toContain("<StepDialog");
  });

  it("Balance tiene un botón de alta y ofrece las tres cosas", () => {
    const source = read("components/finance/balance-client.tsx");
    expect(source.match(/<AddButton/g)).toHaveLength(1);
    for (const label of ["Pago recibido", "Gasto", "Cuenta por cobrar"]) expect(source).toContain(`label: "${label}"`);
  });
});
