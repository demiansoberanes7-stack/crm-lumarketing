import { describe, expect, it } from "vitest";
import { buildAcquisition, share, type AcquisitionGroup } from "@/lib/acquisition-report";

const group = (over: Partial<AcquisitionGroup>): AcquisitionGroup => ({ channel: "Meta Ads", campaign: "Verano", property: null, advisorId: "u1", advisor: "Ana", prospects: 1, qualified: 0, assigned: 1, followed: 0, appointments: 0, won: 0, ...over });
const rows = [
  group({ prospects: 4, qualified: 2, assigned: 4, won: 1 }),
  group({ campaign: " VERANO ", advisorId: "u2", advisor: "Beto", prospects: 1 }),
  group({ channel: "Sitio web", campaign: null, advisorId: null, advisor: "Sin asesor", prospects: 3, assigned: 0 }),
];
const spend = [{ name: "Verano", spendCents: 100_00, currency: "MXN" }];

describe("captación de prospectos", () => {
  it("suma por canal, campaña y asesor sin contar a nadie dos veces", () => {
    const report = buildAcquisition(rows, spend);
    expect(report.totals).toEqual({ prospects: 8, qualified: 2, assigned: 5, followed: 0, appointments: 0, won: 1 });
    expect(report.byChannel.map((row) => [row.name, row.prospects])).toEqual([["Meta Ads", 5], ["Sitio web", 3]]);
    expect(report.byAdvisor.map((row) => [row.name, row.prospects])).toEqual([["Ana", 4], ["Sin asesor", 3], ["Beto", 1]]);
  });

  it("une la campaña aunque cambien mayúsculas y espacios, y saca el costo real", () => {
    expect(buildAcquisition(rows, spend).byCampaign).toEqual([expect.objectContaining({ name: "Verano", prospects: 5, spendCents: 100_00, costCents: 20_00, currency: "MXN" })]);
  });

  it("no inventa costos: sin inversión con ese nombre, con dos monedas o con canal filtrado", () => {
    const none = { spendCents: null, costCents: null };
    expect(buildAcquisition(rows, [{ ...spend[0]!, name: "Otra" }]).byCampaign[0]).toMatchObject(none);
    expect(buildAcquisition(rows, [...spend, { ...spend[0]!, currency: "USD" }]).byCampaign[0]).toMatchObject(none);
    expect(buildAcquisition(rows, spend, { channel: "Meta Ads" }).byCampaign[0]).toMatchObject(none);
  });

  it("filtra las cifras y conserva las opciones del filtro", () => {
    const report = buildAcquisition(rows, spend, { channel: "Sitio web" });
    expect(report.totals.prospects).toBe(3);
    expect(report.channels).toEqual(["Meta Ads", "Sitio web"]);
    expect(report.campaigns).toEqual(["Verano"]);
    expect(buildAcquisition(rows, spend, { campaign: "verano" }).totals.prospects).toBe(5);
  });

  it("filtra por inmueble y por segmento sin repartir la inversión", () => {
    const report = buildAcquisition([...rows, group({ property: "Casa en Playas" })], spend, { property: "Casa en Playas" });
    expect(report.totals.prospects).toBe(1);
    expect(report.properties).toEqual(["Casa en Playas"]);
    expect(report.byCampaign[0]!.costCents).toBeNull();
    expect(buildAcquisition(rows, spend, { partial: true }).byCampaign[0]!.spendCents).toBeNull();
  });

  it("sin prospectos no hay porcentaje", () => {
    expect(share(0, 0)).toBeNull();
    expect(share(1, 4)).toBe("25%");
  });
});
