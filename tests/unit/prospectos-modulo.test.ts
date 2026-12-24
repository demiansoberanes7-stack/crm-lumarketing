import { readFileSync } from "node:fs";
import path from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { navSectionsFor } from "@/config/nav";
import { markAsCustomer } from "@/server/leads/customer";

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
    expect(client).toContain('module: "Comercial · Clientes"');
    expect(client).toContain('module: "Comercial · Prospectos"');
  });

  it("marcar como cliente no pisa la fecha de quien ya lo era", async () => {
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
    const at = new Date("2026-12-24T00:00:00.000Z");
    await markAsCustomer(db, { organizationId: "org_1", contactId: "ct_1", at });
    expect(calls[0]?.values.customerSince).toBe(at);
    expect(calls[0]?.sql).toContain('"contact"."customer_since" is null');
    expect(calls[0]?.sql).toContain('"contact"."organization_id"');
  });
});
