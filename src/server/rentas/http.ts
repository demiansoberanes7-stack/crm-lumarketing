import { apiError } from "@/lib/api";
import { RentalError } from "./domain";

export function rentalErrorResponse(error: unknown): Response {
  if (error instanceof RentalError) {
    return apiError(error.status, error.code, error.message);
  }
  throw error;
}
