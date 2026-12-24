import { apiError } from "@/lib/api";
import { SHEET_LIMITS } from "@/lib/spreadsheet/model";

/** Un archivo enorme se rechaza antes de leerlo entero en memoria. */
export function tooLarge(req: Request): Response | null {
  return Number(req.headers.get("content-length") ?? 0) > SHEET_LIMITS.bytes
    ? apiError(413, "too_large", "El archivo es demasiado grande. Divídelo en dos.")
    : null;
}
