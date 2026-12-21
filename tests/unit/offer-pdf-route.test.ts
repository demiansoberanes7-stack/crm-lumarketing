import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPropertyOffer: vi.fn(),
  getBusinessSettings: vi.fn(),
  getBranding: vi.fn(),
  productImageFilesForPdf: vi.fn(),
  recordDiagnostic: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    withAuth: (handler: (session: { organizationId: string }, ...args: unknown[]) => Promise<Response>) =>
      (...args: unknown[]) => handler({ organizationId: "org_1" }, ...args),
  };
});
vi.mock("@/server/offers/service", () => ({ getPropertyOffer: mocks.getPropertyOffer }));
vi.mock("@/server/business-settings", () => ({ getBusinessSettings: mocks.getBusinessSettings }));
vi.mock("@/server/branding", () => ({ getBranding: mocks.getBranding }));
vi.mock("@/server/catalog/images", () => ({ productImageFilesForPdf: mocks.productImageFilesForPdf }));
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: mocks.recordDiagnostic }));

import { GET } from "@/app/api/ofertas/[id]/pdf/route";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.recordDiagnostic.mockResolvedValue(undefined);
});

describe("GET /api/ofertas/[id]/pdf", () => {
  it("registra la causa técnica y devuelve un error recuperable cuando la generación falla", async () => {
    mocks.getPropertyOffer.mockRejectedValue(new Error("PDF font failure"));
    const response = await GET(new Request("https://crm.test/api/ofertas/off_1/pdf"), {
      params: Promise.resolve({ id: "off_1" }),
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: { code: "offer_pdf_failed" } });
    expect(mocks.recordDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "org_1",
      source: "offers",
      code: "api_failed",
      metadata: { operation: "download-offer-pdf" },
    }));
  });
});
