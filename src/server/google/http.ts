import { apiError } from "@/lib/api";
import { GoogleError } from "./connections";

const STATUS = { needs_reauth: 409, scope: 409, forbidden: 403, api_disabled: 409, quota: 429, temporary: 503, config: 409, not_found: 404, ads_access: 409 } as const;
/** Los fallos previstos responden con lo que hay que hacer; lo demás sigue siendo un 500 diagnosticado. */
export async function googleAnswer(work: () => Promise<unknown>): Promise<Response> {
  try { return Response.json(await work()); } catch (error) {
    if (error instanceof GoogleError) return apiError(STATUS[error.code], `google_${error.code}`, error.message);
    throw error;
  }
}
