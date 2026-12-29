import { RealEstateClient } from "@/components/dashboard/real-estate-client";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function RealEstatePage() {
  await requireSession();
  return <RealEstateClient />;
}
