import { notFound } from "next/navigation";
import { PhotoCleaner } from "@/components/photos/photo-cleaner";
import { requireSession } from "@/lib/auth/session";
import { featureOn } from "@/server/features";

export const dynamic = "force-dynamic";

export default async function PhotosPage() {
  if (!featureOn("fotos")) notFound();
  await requireSession();
  return <PhotoCleaner />;
}
