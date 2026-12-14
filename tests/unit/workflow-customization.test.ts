import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("Ajustes de operación", () => {
  it("renombra el dato de proveedor sin cambiar el campo que se guarda", () => {
    const source = read("src/components/suppliers/suppliers-client.tsx");
    expect(source).toContain("Servicio o producto");
    expect(source).toContain("contactName: form.contactName || null");
  });

  it("limita la captura manual de dirección a los cinco campos solicitados", () => {
    const source = read("src/components/catalog/location-picker.tsx");
    for (const field of ["Estado", "Ciudad", "Colonia / fraccionamiento", "Calle", "Código postal"]) {
      expect(source).toContain(field);
    }
    for (const id of ["ub-pais", "ub-municipio", "ub-exterior", "ub-interior", "ub-lat", "ub-lon"]) {
      expect(source).not.toContain(`id="${id}"`);
    }
  });

  it("muestra el recorrido y acciones del bot sin presentar el panel de evaluación", () => {
    const source = read("src/components/lab/lab-client.tsx");
    expect(source).toContain("Chat de prueba");
    expect(source).toContain("Recorrido del bot");
    expect(source).toContain("Mover en el pipeline");
    expect(source).toContain("Enviar mensaje");
    expect(source).not.toContain("Correr evaluación");
    expect(source).not.toContain("Historial de corridas");
  });

  it("separa ingresos, egresos y neto de la cifra de pipeline en el panel inicial", () => {
    const dashboard = read("src/components/dashboard/dashboard-client.tsx");
    const overview = read("src/components/dashboard/ops-overview.tsx");
    expect(dashboard).toContain("grossExpenses: data.expenses.total");
    expect(dashboard).toContain("netIncome: data.profitability.netIncome");
    expect(overview).toContain("Egresos ${money(kpis.grossExpenses)} · Neto ${money(kpis.netIncome)}");
    expect(overview).not.toContain("pipeline ${money(kpis.pipelineValue)}");
  });

  it("expone código y correlación cuando la API de agenda falla", () => {
    const source = read("src/components/bookings/bookings-client.tsx");
    expect(source).toContain('response.headers.get("x-correlation-id")');
    expect(source).toContain("${endpoint} respondió ${response.status}");
    expect(source).toContain("Configuración → Diagnósticos");
  });

  it("reutiliza contactos sintéticos sin depender del nombre de un índice específico", () => {
    const source = read("src/server/lab/runner.ts");
    expect(source).toContain("eq(schema.contact.channel, \"whatsapp\")");
    expect(source).toContain(".onConflictDoNothing();");
    expect(source).not.toContain(".onConflictDoNothing({");
  });
});
