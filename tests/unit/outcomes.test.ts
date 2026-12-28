import { describe, expect, it } from "vitest";
import { followUpKey, followUpSchema } from "@/lib/outcomes";
import { ARCHIVED_STATUSES } from "@/lib/agenda/dto";
import { STATUS_LABEL } from "@/components/agenda/labels";
import { toneFor } from "@/lib/agenda/view-model";

const at = "2026-12-28T18:00:00.000Z";

describe("resultado de citas y tareas vencidas", () => {
  it("acepta los cuatro resultados y nada más", () => {
    for (const result of ["hecha", "concluida", "no_realizada"]) expect(followUpSchema.safeParse({ result, at }).success).toBe(true);
    expect(followUpSchema.safeParse({ result: "cancelada", at }).success).toBe(false);
    expect(followUpSchema.safeParse({ result: "hecha" }).success).toBe(false);
  });
  it("reagendar pide una fecha real; la hora solo falta si la tarea no tiene horario", () => {
    const move = { result: "reagendada", at, day: "2026-12-30", time: "10:30" };
    expect(followUpSchema.safeParse(move).success).toBe(true);
    expect(followUpSchema.safeParse({ ...move, time: null }).success).toBe(true);
    expect(followUpSchema.safeParse({ ...move, day: "2026-02-31" }).success).toBe(false);
    expect(followUpSchema.safeParse({ ...move, time: "25:00" }).success).toBe(false);
  });
  it("lo dejado para después vuelve a preguntarse si cambia de fecha", () => {
    expect(followUpKey({ kind: "cita", id: "bk_1", at })).not.toBe(followUpKey({ kind: "cita", id: "bk_1", at: "2026-12-29T18:00:00.000Z" }));
  });
  it("lo archivado tiene nombre y color, y lo agendado no se archiva", () => {
    for (const status of ARCHIVED_STATUSES) {
      expect(STATUS_LABEL[status]).toBeTruthy();
      expect(toneFor({ kind: "session", status })).toBe(status);
    }
    expect(ARCHIVED_STATUSES).not.toContain("agendada");
  });
});
