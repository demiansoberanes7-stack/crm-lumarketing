import { describe, expect, it } from "vitest";
import { googleLeadSchema, parseGoogleLead } from "@/lib/google-form-lead";

const body = {
  lead_id: "abc", google_key: "clave", api_version: "1.0", form_id: 123, campaign_id: 987654321, lead_submit_time: "2026-12-01T12:30:00Z", campo_nuevo: { x: 1 },
  user_column_data: [
    { column_id: "FULL_NAME", string_value: "Ana Ruiz" }, { column_id: "PHONE_NUMBER", string_value: "+52 664 123 4567" }, { column_id: "EMAIL", string_value: "Ana@Correo.mx" },
    { column_id: "PRICE_RANGE", string_value: "2 millones" }, { column_id: "PREFERRED_LOCATION", string_value: "Playas" },
    { column_id: "que_credito_usaras", column_name: "¿Qué crédito usarás?", string_value: "Infonavit" },
  ],
};

describe("formularios de Google Ads", () => {
  it("lee los datos, las respuestas y la campaña, e ignora campos nuevos", () => {
    const { lead, campaignName, submittedAt } = parseGoogleLead(googleLeadSchema.parse(body));
    expect(lead).toMatchObject({ name: "Ana Ruiz", phone: "526641234567", email: "ana@correo.mx" });
    expect(lead.ficha).toMatchObject({ zona_interes: "Playas", tipo_credito: "Infonavit", campaña: "Google Ads 987654321" });
    expect(lead.ficha.presupuesto).toBeTruthy();
    expect(lead.note).toContain("Llenó el formulario de Google Ads «123».");
    expect(campaignName).toBe("Google Ads 987654321");
    expect(submittedAt.toISOString()).toBe("2026-12-01T12:30:00.000Z");
  });

  it("sin teléfono, fecha ni campaña no inventa nada", () => {
    const { lead, campaignName, submittedAt } = parseGoogleLead(googleLeadSchema.parse({ lead_id: "x", google_key: "k", lead_submit_time: "ayer" }));
    expect(lead).toMatchObject({ name: "Sin nombre", phone: null, email: null });
    expect(campaignName).toBeNull();
    expect(Date.now() - submittedAt.getTime()).toBeLessThan(5000);
  });

  it("rechaza un envío sin identificador o sin clave", () => {
    expect(googleLeadSchema.safeParse({ ...body, lead_id: undefined }).success).toBe(false);
    expect(googleLeadSchema.safeParse({ ...body, google_key: undefined }).success).toBe(false);
  });
});
