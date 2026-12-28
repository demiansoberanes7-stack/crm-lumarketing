import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { featureOn } from "@/server/features";
import { SocialClient } from "@/components/social/social-client";

export const dynamic = "force-dynamic";

export default async function SocialPage() {
  if (!featureOn("ads")) notFound();
  await requireSession();
  return <SocialClient />;
}
