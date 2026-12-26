import { readFileSync } from "node:fs";
import path from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { navSectionsFor } from "@/config/nav";
import { syncContactType } from "@/server/leads/contact-type";

const read = (...parts: string[]) => readFileSync(path.resolve(import.meta.dirname, "..", "..", ...parts), "utf8");

describe("módulo Prospectos", () => {
  it("va en el menú, justo antes de Clientes", () => {
    const hrefs = navSectionsFor({ agenda: true }).flatMap((section) => section.items.map((item) => item.href));
    expect(hrefs.indexOf("/prospectos")).toBe(hrefs.indexOf("/contacts") - 1);
  });

  it("comparte la pantalla de Clientes y cada módulo pide solo lo suyo", () => {
    expect(read("src", "app", "(app)", "prospectos", "page.tsx")).toContain('estado="prospecto"');
    expect(read("src", "app", "(app)", "contacts", "page.tsx")).toContain('estado="cliente"');
    const client = read("src", "components", "contacts", "contacts-client.tsx");
    expect(client).toContain('from "@/components/page-header"');
    expect(client).toContain('module: "Operación · Clientes"');
    expect(client).toContain('module: "Operación · Prospectos"');
  });

  it("el botón dice siempre «Convertir a cliente», sin la etiqueta editable", () => {
    const client = read("src", "components", "contacts", "contacts-client.tsx");
    expect(client.match(/"Convertir a cliente"/g)).toHaveLength(2);
    expect(client).not.toContain("Convertir en ");
  });

  it("cambiar de pipeline actualiza el tipo y nunca convierte en cliente", async () => {
    const calls: { values: Record<string, unknown>; sql: string }[] = [];
    const db = {
      update: () => ({
        set: (values: Record<string, unknown>) => ({
          where: async (condition: unknown) => {
            calls.push({ values, sql: new PgDialect().sqlToQuery(condition as never).sql });
          },
        }),
      }),
    };
    for (const pipeline of ["clientes", "prospectos", "a-medida", null]) {
      await syncContactType(db, { organizationId: "org_1", contactId: "ct_1", pipeline });
    }
    expect(calls.map((call) => call.values)).toEqual([{ contactType: "cliente" }, { contactType: "prospecto" }]);
    expect(calls[0]?.sql).toContain('"contact"."organization_id"');
  });
});
