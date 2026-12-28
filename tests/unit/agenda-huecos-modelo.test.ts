import { describe, expect, it } from "vitest";
import { CABECERA_HUECOS, findOffered, mapaDeHuecosParaModelo } from "@/server/agenda/offers";
import { zonedWallClockToUtc } from "@/lib/time/slots";

/**
 * 015 / issue #50 — Al modelo solo se le pide lo que puede leer: la fecha y la
 * hora ofrecidas. El instante UTC lo calcula el motor.
 */
const TZ = "America/Mexico_City";
const NOW = new Date("2026-09-06T12:00:00Z");
const OFERTAS = [
  { startUtc: "2026-09-07T15:00:00.000Z", label: "lun 7 sep, 09:00" },
  { startUtc: "2026-09-07T17:00:00.000Z", label: "lun 7 sep, 11:00" },
  { startUtc: "2026-09-08T15:00:00.000Z", label: "mar 8 sep, 09:00" },
];

describe("mapaDeHuecosParaModelo", () => {
  it("agrupa por día, en la hora del negocio", () => {
    expect(mapaDeHuecosParaModelo(OFERTAS, TZ, NOW)).toBe(
      [CABECERA_HUECOS, "- 2026-09-07: 09:00, 11:00", "- 2026-09-08: 09:00"].join("\n")
    );
  });

  it("sin oferta vigente no hay bloque: hay que ofrecer antes de reservar", () => {
    expect(mapaDeHuecosParaModelo([], TZ, NOW)).toBeNull();
    expect(mapaDeHuecosParaModelo(OFERTAS, TZ, new Date("2026-10-01T00:00:00Z"))).toBeNull();
  });

  it("toda fecha y hora del mapa es aceptada por findOffered", () => {
    const mapa = mapaDeHuecosParaModelo(OFERTAS, TZ, NOW)!;
    const pares = mapa.split("\n").slice(1).flatMap((linea) => {
      const [dia, horas] = linea.slice(2).split(": ") as [string, string];
      return horas.split(", ").map((hora) => zonedWallClockToUtc(dia, hora, TZ)!.toISOString());
    });
    expect(pares).toHaveLength(OFERTAS.length);
    for (const iso of pares) expect(findOffered(OFERTAS, iso)).not.toBeNull();
  });
});
