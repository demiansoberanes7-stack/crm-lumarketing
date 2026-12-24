import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { beat, resetWorkerHealth, stoppedWorkers, workerFailed, workerStarted } from "@/server/worker-health";

const MINUTE = 60_000;

describe("señal de vida de las tareas internas", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-24T12:00:00Z") });
    resetWorkerHealth();
  });
  afterEach(() => {
    resetWorkerHealth();
    vi.useRealTimers();
  });

  it("no reporta nada mientras la tarea siga dando vueltas", () => {
    workerStarted("mensajes");
    for (let i = 0; i < 40; i++) {
      vi.advanceTimersByTime(MINUTE);
      beat("mensajes");
    }
    expect(stoppedWorkers()).toEqual([]);
  });

  it("nombra la tarea que se quedó callada y la olvida cuando vuelve", () => {
    workerStarted("mensajes");
    workerStarted("correo");
    vi.advanceTimersByTime(11 * MINUTE);
    expect(stoppedWorkers()).toEqual(["Mensajes entrantes"]);
    beat("mensajes");
    expect(stoppedWorkers()).toEqual([]);
  });

  it("reporta de inmediato la que no pudo arrancar", () => {
    workerStarted("agenda");
    workerFailed("agenda");
    expect(stoppedWorkers()).toEqual(["Agenda"]);
  });

  it("no confunde un servidor dormido con una tarea detenida", () => {
    workerStarted("mensajes");
    // El hosting congela el proceso: el reloj salta sin que corra ningún temporizador.
    vi.setSystemTime(Date.now() + 3 * 60 * MINUTE);
    expect(stoppedWorkers()).toEqual([]);
    vi.advanceTimersByTime(11 * MINUTE);
    expect(stoppedWorkers()).toEqual(["Mensajes entrantes"]);
  });

  it("ignora la señal de una tarea que nunca se registró", () => {
    beat("correo");
    expect(stoppedWorkers()).toEqual([]);
  });
});
