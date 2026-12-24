import { afterEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";
import { canReusePreparedStatements, reusePreparedStatements } from "@/lib/db";

afterEach(() => vi.unstubAllEnvs());

describe("sentencias preparadas", () => {
  it("se usan con conexión directa o pooler de sesión, nunca con el de transacción", () => {
    expect(canReusePreparedStatements("postgres://u:p@db.example:5432/crm")).toBe(true);
    expect(canReusePreparedStatements("postgres://u:p@db.example:6543/crm")).toBe(false);
    expect(canReusePreparedStatements("postgres://u:p@db.example:5432/crm?pgbouncer=true")).toBe(false);
    vi.stubEnv("DB_PREPARE", "false");
    expect(canReusePreparedStatements("postgres://u:p@db.example:5432/crm")).toBe(false);
  });

  it("prepara las consultas con parámetros, también dentro de transacciones y savepoints", async () => {
    const calls: { args: unknown[]; options: unknown }[] = [];
    const scope = () => ({
      unsafe: (_query: string, args: unknown[], options: unknown) => { calls.push({ args, options }); },
      savepoint: async (run: (inner: unknown) => unknown) => run(scope()),
    });
    const client = reusePreparedStatements({
      ...scope(),
      begin: async (run: (tx: unknown) => unknown) => run(scope()),
    } as unknown as postgres.Sql);

    client.unsafe("select $1", ["a"], { prepare: false });
    client.unsafe("select 1");
    await client.begin(async (tx) => {
      tx.unsafe("select $1", ["b"]);
      await tx.savepoint(async (inner) => { inner.unsafe("select $1", ["c"]); });
    });

    expect(calls.filter((call) => call.args.length > 0).map((call) => call.options))
      .toEqual([{ prepare: true }, { prepare: true }, { prepare: true }]);
    expect(calls.find((call) => call.args.length === 0)?.options).toEqual({});
  });
});
