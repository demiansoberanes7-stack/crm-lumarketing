import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/health/live/route";

describe("health liveness", () => {
  it("responde sin consultar dependencias de PostgreSQL", async () => {
    const response = await GET(new Request("http://localhost/api/health/live"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});
