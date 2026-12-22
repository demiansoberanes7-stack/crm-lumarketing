import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { schema } from "@/lib/db";
import { VISITA_KINDS, VISITA_STATUSES } from "@/server/visitas/service";

describe("visitas inmobiliarias", () => {
  it("expone los 4 tipos de visita y los 10 estatus requeridos", () => {
    expect(VISITA_KINDS).toEqual([
      "visita",
      "segunda_visita",
      "recorrido_virtual",
      "casa_abierta",
    ]);

    expect(VISITA_STATUSES).toHaveLength(10);
    expect(VISITA_STATUSES).toContain("pendiente");
    expect(VISITA_STATUSES).toContain("aprobada");
    expect(VISITA_STATUSES).toContain("retrasada");
    expect(VISITA_STATUSES).toContain("completada");
    expect(VISITA_STATUSES).toContain("no_se_presento");
  });

  it("persiste booking, visita e historial como instantes con zona horaria", () => {
    expect(schema.booking.scheduledAt.getSQLType()).toBe("timestamp with time zone");
    expect(schema.visitaInmobiliaria.scheduledAt.getSQLType()).toBe("timestamp with time zone");
    expect(schema.visitaInmobiliariaEvento.scheduledAt.getSQLType()).toBe("timestamp with time zone");

    const root = path.resolve(import.meta.dirname, "..", "..");
    const migration = readFileSync(path.join(root, "drizzle/0105_agenda_timestamptz.sql"), "utf8");
    const journal = JSON.parse(readFileSync(path.join(root, "drizzle/meta/_journal.json"), "utf8")) as {
      entries: { idx: number; tag: string }[];
    };
    expect(migration.match(/ALTER COLUMN "scheduled_at" TYPE timestamptz/g)).toHaveLength(3);
    expect(migration.match(/USING "scheduled_at" AT TIME ZONE 'UTC'/g)).toHaveLength(3);
    expect(journal.entries.find((entry) => entry.idx === 105)).toMatchObject({
      tag: "0105_agenda_timestamptz",
    });
  });
});
