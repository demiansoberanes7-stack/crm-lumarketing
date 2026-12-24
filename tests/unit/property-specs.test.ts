import { describe, expect, it } from "vitest";
import { isCoordinateKey, propertySpecs } from "@/lib/catalog/property-specs";

describe("propertySpecs", () => {
  it("uses the inventory aliases and keeps the four flyer fields in order", () => {
    expect(propertySpecs({ "M²": "180", RECAMARAS: "2", "Baños": "1.5", estacionamiento: "1" })).toEqual([
      { key: "surface", label: "Superficie", value: "180" },
      { key: "rooms", label: "Recámaras", value: "2" },
      { key: "bathrooms", label: "Baños", value: "1.5" },
      { key: "parking", label: "Autos", value: "1" },
    ]);
  });

  it("uses a dash for missing or hidden values", () => {
    expect(propertySpecs({ recamaras: "2" }, {
      showSurface: false, showRooms: true, showBathrooms: true, showParking: false,
    }).map(({ value }) => value)).toEqual(["—", "2", "—", "—"]);
  });
});

describe("isCoordinateKey", () => {
  it("reconoce las coordenadas sin confundirlas con otros datos", () => {
    expect(["Latitud", " longitud ", "LAT", "lng"].every(isCoordinateKey)).toBe(true);
    expect(["Calle", "Colonia", "Niveles", "Código postal"].some(isCoordinateKey)).toBe(false);
  });
});
